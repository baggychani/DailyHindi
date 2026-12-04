import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
async function start(data, port, t) {
  const child = spawn(process.execPath, ['--no-warnings', 'server.mjs'], {
    cwd: root, env: { ...process.env, DAILYHINDI_DATA: data, PORT: String(port) }, stdio: 'ignore',
  });
  t.after(async () => {
    if (child.exitCode !== null || child.signalCode) return;
    const done = once(child, 'exit');
    child.kill();
    await done;
  });
  const call = async (route, body, status = 200) => {
    const r = await fetch(`http://127.0.0.1:${port}/api/${route}`, body ? {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    } : {});
    assert.equal(r.status, status, route);
    if (r.ok) return r.json();
  };
  for (let i = 0; i < 100; i++) {
    try { await call('ping'); return call; } catch { await new Promise(r => setTimeout(r, 100)); }
  }
  throw new Error('server did not start');
}

test('프로필은 연동 폴더에서 공유하고 기기 이름은 각각 유지한다', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-profile-'));
  const port = 32000 + Math.floor(Math.random() * 10000);
  const drive = path.join(tmp, 'drive');
  fs.mkdirSync(drive);
  const a = await start(path.join(tmp, 'a'), port, t);
  const b = await start(path.join(tmp, 'b'), port + 1, t);
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }));
  const local = { nickname: '하루', photo: '' };
  const desk = { name: '집 컴퓨터', type: 'desktop' };
  const laptop = { name: '여행용', type: 'laptop' };
  for (const nickname of ['가'.repeat(250), '가'.repeat(31), '   ', '\u200B', '이름\u202E', '두\n줄']) {
    await a('profile', { nickname, photo: '' }, 400);
  }
  for (const nickname of ['가'.repeat(30), 'पढ़ाई 🌿', '하루 👩‍💻', '']) {
    assert.equal((await a('profile', { nickname, photo: '' })).nickname, nickname);
  }
  await a('devices', { name: '가'.repeat(61), type: 'desktop' }, 400);
  await a('devices', { name: '\u200B', type: 'desktop' }, 400);
  await a('profile', { nickname: 'x', photo: 'invalid' }, 400);
  await a('devices', { name: ' ', type: 'other' }, 400);
  await a('profile', local);
  await a('devices', desk);
  assert.equal((await b('profile')).nickname, '');
  assert.deepEqual((await a('devices')).others, []);
  await a('lang', { lang: 'hi' });
  await b('lang', { lang: 'es' });
  await a('sync/connect', { path: drive, use: 'here' });
  await b('profile', { nickname: '이전 프로필', photo: '' });
  await b('sync/connect', { path: drive, use: 'here' });
  assert.deepEqual(await b('profile'), local);
  await b('devices', laptop);
  const info = await a('devices');
  assert.equal(info.current.name, desk.name);
  assert.equal(info.others.length, 1);
  assert.equal(info.others[0].name, laptop.name);
  assert.equal(info.others[0].type, 'laptop');
  assert.equal((await b('devices')).others[0].name, desk.name);
  assert.equal(JSON.parse(fs.readFileSync(path.join(drive, 'DailyLanguages', 'DailySpanish.lock'))).name, laptop.name);
  const edit = { nickname: '하루 둘', photo: 'data:image/jpeg;base64,/9j/2Q==' };
  await b('profile', edit);
  assert.deepEqual(await a('profile'), edit);
  await b('sync/disconnect', {});
  assert.deepEqual((await a('devices')).others, []);
  assert.deepEqual(await b('profile'), edit);
  await b('profile', local);
  assert.deepEqual(await a('profile'), edit);
  assert.equal((await b('devices')).current.name, laptop.name);
});
