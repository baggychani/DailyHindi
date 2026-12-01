// 서버가 언제 저절로 꺼지는지 — 시간을 짧게 줄여서 확인 (45분 → 0.8초, 하루 → 2.5초)
// 창이 열려 있는데 조용한 것(노트북 잠자기·브라우저가 창을 재움)으로는 꺼지지 않아야 "연결 끊김"이 안 뜸
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const procs = [], dirs = [];
after(() => { procs.forEach((p) => p.kill()); dirs.forEach((d) => { try { fs.rmSync(d, { recursive: true, force: true }); } catch {} }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 다른 테스트와 겹치지 않는 포트 (8600~8999)
async function start() {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-idle-'));
  dirs.push(data);
  const port = 8600 + Math.floor(Math.random() * 400);
  const p = spawn(process.execPath, ['--no-warnings', 'server.mjs'], {
    cwd: ROOT, stdio: 'ignore',
    env: { ...process.env, PORT: String(port), DAILYHINDI_DATA: data, DAILYHINDI_IDLE_MS: '800', DAILYHINDI_QUIET_MS: '2500', DAILYHINDI_IDLE_TICK_MS: '100' },
  });
  procs.push(p);
  const s = { exited: false, log: () => { try { return fs.readFileSync(path.join(data, 'server.log'), 'utf8'); } catch { return ''; } } };
  p.on('exit', () => { s.exited = true; });
  const B = `http://127.0.0.1:${port}`;
  s.call = (method, url) => fetch(B + url, { method });
  for (let i = 0; i < 100; i++) {
    try { if ((await s.call('GET', '/api/ping')).ok) break; } catch {}
    await sleep(100);
  }
  s.waitExit = async (ms) => { const end = Date.now() + ms; while (!s.exited && Date.now() < end) await sleep(50); return s.exited; };
  return s;
}

test('창이 열려 있는데 조용하면(신호 없음) 45분이 지나도 안 꺼짐 · 하루 넘게 아무 신호가 없을 때만 꺼짐', async () => {
  const s = await start();
  await sleep(1500); // 45분(0.8초)보다 오래 아무 요청 없음
  assert.equal(s.exited, false, '창을 닫았다는 신호 없이 꺼지면 안 됨');
  assert.ok(await s.waitExit(8000), '하루(2.5초) 넘게 신호가 없으면 꺼져야 함');
  assert.match(s.log(), /오래 아무 신호가 없음/);
});

test('창을 닫으면(bye) 45분 뒤 꺼짐', async () => {
  const s = await start();
  assert.equal((await s.call('POST', '/api/bye')).status, 200);
  await sleep(200);
  assert.equal(s.exited, false, '닫자마자 꺼지지는 않음');
  assert.ok(await s.waitExit(6000));
  assert.match(s.log(), /앱 창을 닫고 쉬는 중/);
});

test('닫았다가 곧 다른 요청이 오면(새로 고침) 열린 창으로 봄', async () => {
  const s = await start();
  await s.call('POST', '/api/bye');
  await s.call('GET', '/api/ping'); // 새로 고친 화면
  await sleep(1500);
  assert.equal(s.exited, false);
});
