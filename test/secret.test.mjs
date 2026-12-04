// 금고(secret.mjs): ChatGPT 토큰·Azure 키 암호화. Windows에서는 진짜 DPAPI(PowerShell)로 확인
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createVault } from '../secret.mjs';

const win = process.platform === 'win32';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dailyhindi-vault-'));
const SECRET = { access: 'acc-secret-123', refresh: 'ref-secret-456' };

test('Windows: 잠가 쓰고 다시 켜도(새 금고) 풂 · 파일에 글자가 안 남음 · 위조하면 못 풂', { skip: !win }, async () => {
  const dir = tmp(), logs = [];
  try {
    const v = createVault({ dir, log: (...a) => logs.push(a.join(' ')) });
    assert.equal(v.enabled, true);
    const sealed = await v.seal(SECRET);
    assert.match(sealed.$enc, /^v1\./);
    assert.ok(!JSON.stringify(sealed).includes('secret'));
    assert.deepEqual(await v.open(sealed), SECRET);
    assert.notEqual((await v.seal(SECRET)).$enc, sealed.$enc); // 매번 다른 iv

    const key = fs.readFileSync(path.join(dir, 'secret.key'), 'utf8');
    assert.ok(key.length > 100); // DPAPI로 잠긴 덩어리 (열쇠 32바이트 그대로가 아님)

    const again = createVault({ dir }); // 서버를 다시 켠 것과 같음
    assert.deepEqual(await again.open(sealed), SECRET);

    const [a, iv, tag, ct] = sealed.$enc.split('.');
    const forged = { $enc: [a, iv, tag, Buffer.from('x' + Buffer.from(ct, 'base64').toString('latin1'), 'latin1').toString('base64')].join('.') };
    assert.equal(await again.open(forged), null);
    assert.equal(await again.open({ $enc: 'v9.a.b.c' }), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Windows: 열쇠 파일이 깨졌으면 새 열쇠 (예전 비밀은 null → 다시 로그인)', { skip: !win }, async () => {
  const dir = tmp(), logs = [];
  try {
    const sealed = await createVault({ dir }).seal(SECRET);
    fs.writeFileSync(path.join(dir, 'secret.key'), Buffer.from('not a dpapi blob').toString('base64'));
    const v = createVault({ dir, log: (m) => logs.push(m) });
    assert.equal(await v.open(sealed), null);
    assert.ok(logs.some((m) => /새로 만듦/.test(m)));
    assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('secret.key.bad-')));
    assert.deepEqual(await v.open(await v.seal('new')), 'new');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('PowerShell이 잠깐 느려 못 풀면 열쇠를 그대로 두고 다음에 다시 (저장된 로그인·키를 잃지 않음)', async () => {
  const dir = tmp(), logs = [];
  // 가짜 DPAPI: 열쇠를 그대로 돌려줌. slow가 켜져 있으면 시간 초과처럼 실패
  let slow = false, calls = 0;
  const run = async (op, buf) => { calls++; if (slow) throw Object.assign(new Error('DPAPI 시간 초과'), { slow: true }); return Buffer.from(buf); };
  try {
    const sealed = await createVault({ dir, platform: 'win32', env: {}, run }).seal(SECRET);
    const keyBefore = fs.readFileSync(path.join(dir, 'secret.key'), 'utf8');
    slow = true;
    const v = createVault({ dir, platform: 'win32', env: {}, run, retryMs: 1, log: (m) => logs.push(m) });
    await assert.rejects(v.open(sealed), (e) => e.busy === true); // null(= 연결 끊김)이 아니라 잠시 뒤 다시
    assert.equal(calls >= 4, true); // 처음 하나 + 세 번 시도
    assert.equal(fs.readFileSync(path.join(dir, 'secret.key'), 'utf8'), keyBefore); // 열쇠를 새로 만들지 않음
    assert.ok(!fs.readdirSync(dir).some((f) => f.includes('.bad-')));
    await assert.rejects(v.seal('x'), (e) => e.busy === true); // 평문으로 저장하지도 않음
    slow = false;
    assert.deepEqual(await v.open(sealed), SECRET); // 나아지면 그대로 풂
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('예전 평문 값은 그대로 읽힘 (부르는 쪽이 다시 저장하면 암호화로 옮겨짐)', async () => {
  const dir = tmp();
  try {
    const v = createVault({ dir, env: { DAILYHINDI_VAULT: 'off' } });
    assert.deepEqual(await v.open(SECRET), SECRET);
    assert.equal(await v.open('plain-key'), 'plain-key');
    assert.equal(await v.open(undefined), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Windows가 아니면(또는 꺼 두면) 평문 · 열쇠 파일 안 만듦 · 암호화된 값은 못 풂', async () => {
  const dir = tmp();
  try {
    const v = createVault({ dir, platform: 'linux' });
    assert.equal(v.enabled, false);
    assert.deepEqual(await v.seal(SECRET), SECRET);
    assert.equal(await v.open({ $enc: 'v1.a.b.c' }), null);
    assert.ok(!fs.existsSync(path.join(dir, 'secret.key')));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
