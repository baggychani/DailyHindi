// 비밀 보관(금고): ChatGPT 토큰·Azure 키를 파일에 암호화해서 씀
//
// - 열쇠: 임의 32바이트. data/secret.key 에 Windows DPAPI(지금 Windows 사용자 계정)로 잠가 둠
//   → 파일만 복사해 가면(다른 컴퓨터·다른 계정·백업 유출) 못 풂. 같은 사용자로 돌아가는 프로그램은 풀 수 있음(DPAPI의 한계)
// - 값: AES-256-GCM. 파일에는 { "$enc": "v1.<iv>.<tag>.<암호문>" } 로 남음
// - Windows가 아니거나 DPAPI를 못 쓰면: 예전처럼 평문(파일 권한 0600)으로 둠
// - 예전 평문 값은 open()이 그대로 돌려줌 → 부르는 쪽이 다시 seal 해서 저장하면 옮겨짐
// - 열쇠가 바뀌었거나 깨졌으면 open()은 null → 부르는 쪽은 "연결 안 됨"으로 처리 (다시 로그인·키 입력)
//
// DPAPI는 Node에 없어서 Windows PowerShell(5.1, 모든 Windows에 있음)을 한 번 불러 씀. 서버마다 한 번, 0.3초쯤.
// 열쇠는 표준 입력으로 주고받음 (명령줄에 안 보이게). DAILYHINDI_VAULT=off 면 평문 (테스트용)
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';

const PS = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const psScript = (op) => `$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$d=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())
$e=[Text.Encoding]::UTF8.GetBytes('DailyLanguages')
$r=[Security.Cryptography.ProtectedData]::${op}($d,$e,[Security.Cryptography.DataProtectionScope]::CurrentUser)
[Console]::Out.Write([Convert]::ToBase64String($r))`;

/** DPAPI 잠그기·풀기 (op: 'Protect' | 'Unprotect') */
function dpapi(op, buf) {
  return new Promise((resolve, reject) => {
    const p = spawn(PS, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(psScript(op), 'utf16le').toString('base64')],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { p.kill(); reject(new Error('DPAPI 시간 초과')); }, 20000);
    p.stdout.on('data', (c) => (out += c));
    p.stderr.on('data', (c) => (err += c));
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    p.on('close', (code) => {
      clearTimeout(timer);
      const b = Buffer.from(out.trim(), 'base64');
      code === 0 && b.length ? resolve(b) : reject(new Error(err.trim().split('\n')[0] || `DPAPI 실패 (${code})`));
    });
    p.stdin.end(buf.toString('base64'));
  });
}

const isSealed = (v) => !!v && typeof v === 'object' && typeof v.$enc === 'string';

export function createVault({ dir, log = () => {}, platform = process.platform, env = process.env }) {
  const FILE = path.join(dir, 'secret.key');
  const off = platform !== 'win32' || env.DAILYHINDI_VAULT === 'off';
  let keyP = null;

  async function load() {
    if (off) return null;
    try {
      const blob = Buffer.from(fs.readFileSync(FILE, 'utf8').trim(), 'base64');
      const k = await dpapi('Unprotect', blob);
      if (k.length === 32) return k;
      throw new Error('열쇠 길이가 맞지 않음');
    } catch (e) {
      if (e.code !== 'ENOENT') {
        log('비밀 열쇠를 풀지 못해 새로 만듦 (저장된 토큰·키는 다시 넣어야 함)', e.message);
        try { fs.renameSync(FILE, `${FILE}.bad-${Date.now()}`); } catch {}
      }
    }
    try {
      const k = randomBytes(32);
      const blob = await dpapi('Protect', k);
      const tmp = `${FILE}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, blob.toString('base64'), { mode: 0o600 });
      // 없을 때만 놓기: 서버 둘이 동시에 만들면 먼저 놓은 열쇠를 둘 다 씀 (나중 것이 덮어써 먼저 것의 비밀을 못 풀게 되지 않게)
      try { fs.linkSync(tmp, FILE); } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        fs.rmSync(tmp, { force: true });
        return await dpapi('Unprotect', Buffer.from(fs.readFileSync(FILE, 'utf8').trim(), 'base64'));
      }
      fs.rmSync(tmp, { force: true });
      return k;
    } catch (e) {
      log('DPAPI를 쓸 수 없어 비밀을 평문으로 둠', e.message);
      return null;
    }
  }
  /** 열쇠 준비 (처음 한 번만 PowerShell). 서버가 켜질 때 미리 불러 두면 첫 질문이 기다리지 않음 */
  const ready = () => (keyP ||= load());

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
