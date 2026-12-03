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
