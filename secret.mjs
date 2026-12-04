// 비밀 보관(금고): ChatGPT 토큰·Azure 키를 파일에 암호화해서 씀
//
// - 열쇠: 임의 32바이트. data/secret.key 에 Windows DPAPI(지금 Windows 사용자 계정)로 잠가 둠
//   → 파일만 복사해 가면(다른 컴퓨터·다른 계정·백업 유출) 못 풂. 같은 사용자로 돌아가는 프로그램은 풀 수 있음(DPAPI의 한계)
// - 값: AES-256-GCM. 파일에는 { "$enc": "v1.<iv>.<tag>.<암호문>" } 로 남음
// - Windows가 아니거나 DPAPI를 못 쓰면: 예전처럼 평문(파일 권한 0600)으로 둠
// - 예전 평문 값은 open()이 그대로 돌려줌 → 부르는 쪽이 다시 seal 해서 저장하면 옮겨짐
// - 열쇠가 바뀌었거나 깨졌으면 open()은 null → 부르는 쪽은 "연결 안 됨"으로 처리 (다시 로그인·키 입력)
// - PowerShell이 잠깐 느려 못 풀면(부팅 직후 등) seal·open이 busy 오류를 던짐 → 부르는 쪽은 지우지 말고 잠시 뒤 다시
//
// DPAPI는 Node에 없어서 Windows PowerShell(5.1, 모든 Windows에 있음)을 한 번 불러 씀. 서버마다 한 번, 0.3초쯤.
// 열쇠는 표준 입력으로 주고받음 (명령줄에 안 보이게). DAILYHINDI_VAULT=off 면 평문 (테스트용)
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';

const PS = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
// 풀기가 "열쇠가 이 사용자 것이 아님·깨짐"으로 실패한 경우만 끝 코드 3 (그때만 열쇠를 새로 만듦)
const psScript = (op) => `$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$d=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())
$e=[Text.Encoding]::UTF8.GetBytes('DailyLanguages')
try { $r=[Security.Cryptography.ProtectedData]::${op}($d,$e,[Security.Cryptography.DataProtectionScope]::CurrentUser) }
catch [Security.Cryptography.CryptographicException] { exit 3 }
[Console]::Out.Write([Convert]::ToBase64String($r))`;

/**
 * DPAPI 잠그기·풀기 (op: 'Protect' | 'Unprotect').
 * 실패: badKey(열쇠가 깨짐·다른 사용자 것) · noDpapi(PowerShell이 없음) · 그 밖(시간 초과 등)은 잠깐 문제 → 다시 해 봄
 */
function dpapi(op, buf, ms = 30000) {
  return new Promise((resolve, reject) => {
    const p = spawn(PS, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(psScript(op), 'utf16le').toString('base64')],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { p.kill(); reject(Object.assign(new Error('DPAPI 시간 초과'), { slow: true })); }, ms);
    p.stdout.on('data', (c) => (out += c));
    p.stderr.on('data', (c) => (err += c));
    p.on('error', (e) => { clearTimeout(timer); reject(Object.assign(e, { noDpapi: e.code === 'ENOENT' })); });
    p.on('close', (code) => {
      clearTimeout(timer);
      const b = Buffer.from(out.trim(), 'base64');
      if (code === 0 && b.length) return resolve(b);
      reject(Object.assign(new Error(err.trim().split('\n')[0] || `DPAPI 실패 (${code})`), { badKey: code === 3 }));
    });
    p.stdin.on('error', () => {}); // 시간 초과로 끝낸 뒤 쓰기 오류는 무시
    p.stdin.end(buf.toString('base64'));
  });
}

const isSealed = (v) => !!v && typeof v === 'object' && typeof v.$enc === 'string';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** run: DPAPI 대신 쓸 함수 (테스트가 느린 PowerShell을 흉내 냄) */
export function createVault({ dir, log = () => {}, platform = process.platform, env = process.env, run = dpapi, retryMs = 2000 }) {
  const FILE = path.join(dir, 'secret.key');
  const off = platform !== 'win32' || env.DAILYHINDI_VAULT === 'off';
  let keyP = null;

  /** 풀기: 부팅 직후처럼 PowerShell이 느린 것은 기다렸다 다시 (세 번, 두 번째부터 더 오래) */
  async function unprotect(blob) {
    for (let i = 0; ; i++) {
      try { return await run('Unprotect', blob, i ? 60000 : 30000); }
      catch (e) { if (e.badKey || e.noDpapi || i >= 2) throw e; await sleep(retryMs); }
    }
  }

  async function load() {
    if (off) return null;
    let blob = null;
    try { blob = Buffer.from(fs.readFileSync(FILE, 'utf8').trim(), 'base64'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (blob) {
      try {
        const k = await unprotect(blob);
        if (k.length === 32) return k;
        log('비밀 열쇠 길이가 맞지 않아 새로 만듦 (저장된 토큰·키는 다시 넣어야 함)');
      } catch (e) {
        // 잠깐 문제(시간 초과 등)면 열쇠를 그대로 두고 다음에 다시 — 새로 만들면 저장된 로그인·키를 모두 잃음
        if (!e.badKey && !e.noDpapi) { log('비밀 열쇠를 지금은 못 풂 (다음에 다시)', e.message); throw Object.assign(new Error('저장된 비밀을 여는 중이에요. 잠시 뒤 다시 해 주세요.'), { busy: true }); }
        if (e.noDpapi) { log('DPAPI를 쓸 수 없어 비밀을 평문으로 둠', e.message); return null; }
        log('비밀 열쇠를 풀지 못해 새로 만듦 (저장된 토큰·키는 다시 넣어야 함)', e.message);
      }
      try { fs.renameSync(FILE, `${FILE}.bad-${Date.now()}`); } catch {}
    }
    try {
      const k = randomBytes(32);
      const blob = await run('Protect', k);
      const tmp = `${FILE}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, blob.toString('base64'), { mode: 0o600 });
      // 없을 때만 놓기: 서버 둘이 동시에 만들면 먼저 놓은 열쇠를 둘 다 씀 (나중 것이 덮어써 먼저 것의 비밀을 못 풀게 되지 않게)
      try { fs.linkSync(tmp, FILE); } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        fs.rmSync(tmp, { force: true });
        return await unprotect(Buffer.from(fs.readFileSync(FILE, 'utf8').trim(), 'base64'));
      }
      fs.rmSync(tmp, { force: true });
      return k;
    } catch (e) {
      if (e.slow) throw Object.assign(new Error('저장된 비밀을 여는 중이에요. 잠시 뒤 다시 해 주세요.'), { busy: true }); // 느리기만 함 → 다음에 다시
      log('DPAPI를 쓸 수 없어 비밀을 평문으로 둠', e.message);
      return null;
    }
  }
  /**
   * 열쇠 준비 (처음 한 번만 PowerShell). 서버가 켜질 때 미리 불러 두면 첫 질문이 기다리지 않음.
   * 잠깐 못 풀면(busy) 던지고 다음에 다시 — 부르는 쪽은 "연결 끊김"으로 보지 말고 잠시 뒤 다시
   */
  const ready = () => (keyP ||= load().catch((e) => { keyP = null; throw e; }));

  /** 값(문자열·객체) → 파일에 쓸 모양 */
  async function seal(value) {
    if (value == null) return value;
    const k = await ready();
    if (!k) return value;
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', k, iv);
    const ct = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
    return { $enc: ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), ct.toString('base64')].join('.') };
  }

  /** 파일에서 읽은 모양 → 값. 평문이면 그대로, 못 풀면 null */
  async function open(stored) {
    if (!isSealed(stored)) return stored ?? null;
    const k = await ready();
    if (!k) return null;
    try {
      const [v, iv, tag, ct] = stored.$enc.split('.');
      if (v !== 'v1') return null;
      const d = createDecipheriv('aes-256-gcm', k, Buffer.from(iv, 'base64'));
      d.setAuthTag(Buffer.from(tag, 'base64'));
      return JSON.parse(Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8'));
    } catch {
      log('저장된 비밀을 풀지 못함 (열쇠가 바뀜)');
      return null;
    }
  }

  return { ready, seal, open, isSealed, get enabled() { return !off; } };
}
