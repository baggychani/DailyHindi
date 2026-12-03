// 코드가 바뀌면 서버가 스스로 새로 켜지는지 — 앱을 임시 폴더에 복사해서 그 복사본의 파일을 바꿈 (진짜 코드·데이터 안 건드림)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { todayStr } from '../public/shared.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// 다른 테스트와 겹치지 않는 포트 (server 5300대·sync 5900대·safety 6000~6899·lang 6900대·ai 7100~7999·tts 9100~9799)
const PORT = 8100 + Math.floor(Math.random() * 400);
const B = `http://127.0.0.1:${PORT}`;
const DATE = todayStr();
let app, data, proc;

const ping = async () => { try { return await (await fetch(B + '/api/ping')).json(); } catch { return null; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) return null;
    await sleep(100);
  }
}
const json = (method, url, body) => fetch(B + url, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) }).then((r) => r.json());

before(async () => {
  app = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-app-'));
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-data-'));
  // 서버 파일(맨 위 .mjs 전부)과 package.json
  for (const f of [...fs.readdirSync(ROOT).filter((x) => x.endsWith('.mjs')), 'package.json']) fs.copyFileSync(path.join(ROOT, f), path.join(app, f));
  // 화면 파일은 맨 위 것만 (글꼴·국기 그림은 이 테스트에 필요 없음)
  fs.mkdirSync(path.join(app, 'public'));
  for (const f of fs.readdirSync(path.join(ROOT, 'public'), { withFileTypes: true }))
    if (f.isFile()) fs.copyFileSync(path.join(ROOT, 'public', f.name), path.join(app, 'public', f.name));
  proc = spawn(process.execPath, ['--no-warnings', 'server.mjs'], {
    cwd: app, stdio: 'ignore', env: { ...process.env, PORT: String(PORT), DAILYHINDI_DATA: data, DAILYHINDI_WATCH_MS: '200' },
  });
  if (!(await until(ping, 10000))) throw new Error('test server did not start');
  await json('POST', '/api/lang', { lang: 'hi' });
  await json('POST', `/api/day/${DATE}/import`, { text: '나는 차를 좋아해\tमुझे चाय पसंद है।' });
});
after(async () => {
  const p = await ping(); // 새로 켜진 서버는 따로 떨어져 돌아서 직접 꺼야 함
  try { if (p?.pid) process.kill(p.pid); } catch {}
  proc?.kill();
  await sleep(300);
  for (const d of [app, data]) try { fs.rmSync(d, { recursive: true, force: true }); } catch {}
});

test('화면 파일만 바뀌면: 서버는 그대로, 버전만 바뀜', async () => {
  const p1 = await ping();
  fs.appendFileSync(path.join(app, 'public', 'app.css'), '\n/* 바뀜 */\n');
  const p2 = await until(async () => { const p = await ping(); return p && p.fp !== p1.fp && p; }, 5000);
  assert.ok(p2, '버전이 바뀌어야 함');
  assert.equal(p2.pid, p1.pid);
  const boot = await (await fetch(B + '/boot.js')).text();
  assert.ok(boot.includes(`BOOT_FP = "${p2.fp}"`), boot);
});

let original;
test('서버 파일에 문법 오류: 예전 서버를 계속 씀', async () => {
  const p1 = await ping();
  original = fs.readFileSync(path.join(app, 'chatgpt.mjs'), 'utf8');
  fs.writeFileSync(path.join(app, 'chatgpt.mjs'), original + '\nlet broken = ;\n');
  const logged = await until(() => {
    try { return fs.readFileSync(path.join(data, 'server.log'), 'utf8').includes('문법 오류'); } catch { return false; }
  }, 8000);
  assert.ok(logged, '문법 오류를 로그에 남겨야 함');
  const p2 = await ping();
  assert.equal(p2.pid, p1.pid);
  assert.equal(p2.fp, p1.fp);
});

test('고치면: 새 서버로 바뀌고 기록은 그대로', async () => {
  const p1 = await ping();
  fs.writeFileSync(path.join(app, 'chatgpt.mjs'), original + '\n// 고침\n');
  const p2 = await until(async () => { const p = await ping(); return p && p.pid !== p1.pid && p; });
  assert.ok(p2, '새 서버로 바뀌어야 함');
  assert.notEqual(p2.fp, p1.fp);
  const day = await json('GET', `/api/day/${DATE}`);
  assert.equal(day.sentences[0].hi, 'मुझे चाय पसंद है।');
  const boot = await (await fetch(B + '/boot.js')).text();
  assert.ok(boot.includes(`BOOT_FP = "${p2.fp}"`));
  assert.match(fs.readFileSync(path.join(data, 'server.log'), 'utf8'), /코드가 바뀌어 서버를 새로 켬/);
});

test('서버가 불러오는 파일은 모두 SERVER_FILES에 (빠지면 바뀌어도 새로 안 켜짐)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'server.mjs'), 'utf8');
  const listed = new Set(JSON.parse(src.match(/const SERVER_FILES = (\[[^\]]*\])/)[1].replace(/'/g, '"')));
  const seen = new Set();
  const walk = (rel) => {
    if (seen.has(rel)) return;
    seen.add(rel);
    const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    for (const m of text.matchAll(/^\s*import\s[^'"]*['"](\.{1,2}\/[^'"]+)['"]/gm))
      walk(path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1])));
  };
  walk('server.mjs');
  for (const f of seen) assert.ok(listed.has(f), `${f} 가 SERVER_FILES에 없음`);
});
