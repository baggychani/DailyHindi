// 기기 연동 테스트 — 임시 폴더 두 개(이 컴퓨터 data, 동기화 폴더)로 서버를 띄우고 "다른 컴퓨터"는 사용 중 표시 파일을 직접 써서 흉내 냄
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { todayStr } from '../public/shared.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = 5900 + Math.floor(Math.random() * 90);
const B = `http://127.0.0.1:${PORT}`;
let data, cloud, proc;

const call = async (method, url, body) => {
  const r = await fetch(B + url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
};
const lockFile = () => path.join(cloud, 'DailyLanguages', 'DailyHindi.lock');
const dbFile = () => path.join(cloud, 'DailyLanguages', 'hindi.db');
const hash = (f) => createHash('sha1').update(fs.readFileSync(f)).digest('hex');
const otherLock = (o) => fs.writeFileSync(lockFile(), JSON.stringify({ id: 'other-pc', name: 'LAPTOP', at: Date.now(), ...o }));

before(async () => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'dh-data-'));
  cloud = fs.mkdtempSync(path.join(os.tmpdir(), 'dh-cloud-'));
  proc = spawn(process.execPath, ['--no-warnings', 'server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DAILYHINDI_DATA: data }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    // 처음 켠 서버는 언어부터 골라야 함 (어느 언어도 기본이 아님) → 테스트는 힌디어로
    try { if ((await fetch(B + '/api/ping')).ok) { await fetch(B + '/api/lang', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lang: 'hi' }) }); return; } } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});
after(() => {
  proc?.kill();
  for (const d of [data, cloud]) try { fs.rmSync(d, { recursive: true, force: true }); } catch {}
});

const mine = async () => (await call('GET', '/api/lang')).json.mine;
function emptyLanguage(name) {
  const d = new DatabaseSync(path.join(cloud, 'DailyLanguages', name));
  try { d.exec('CREATE TABLE sentences (date TEXT, created_at TEXT)'); } finally { d.close(); }
}

test('연결: 지금 기록을 동기화 폴더로 옮기고 사용 중 표시를 씀', async () => {
  assert.equal((await call('POST', `/api/day/${todayStr()}/import`, { text: '한국어\tमुझे चाय पसंद है।' })).status, 200);
  // 이 컴퓨터에 스페인어 기록도 있음 → 연결하면 같이 옮겨져야 함
  await call('POST', '/api/lang', { lang: 'es' });
  await call('POST', `/api/day/${todayStr()}/import`, { text: '차\tEl té' });
  await call('POST', '/api/lang', { lang: 'hi' });
  fs.mkdirSync(path.dirname(dbFile()));
  emptyLanguage('sinhala.db'); // 다른 기기에서 추가하고 아직 문장을 쓰지 않음
  const pv = (await call('POST', '/api/sync/preview', { path: cloud })).json;
  assert.equal(pv.there, null);
  assert.equal(pv.here.sentences, 1);
  const r = (await call('POST', '/api/sync/connect', { path: cloud, use: 'here' })).json;
  assert.equal(r.on, true);
  assert.equal(r.state, 'ok');
  assert.ok(fs.existsSync(dbFile()));
  assert.equal(JSON.parse(fs.readFileSync(lockFile(), 'utf8')).held, true);
  assert.equal((await call('GET', `/api/day/${todayStr()}`)).json.sentences.length, 1);
  assert.ok(fs.readdirSync(path.join(data, 'backups')).some((f) => f.startsWith('before-sync_')));
  assert.ok(fs.existsSync(path.join(cloud, 'DailyLanguages', 'spanish.db')), '다른 언어 기록도 동기화 폴더로');
  // 스페인어로 바꾸면 동기화 폴더의 스페인어 기록을 씀
  await call('POST', '/api/lang', { lang: 'es' });
  assert.equal((await call('GET', `/api/day/${todayStr()}`)).json.sentences[0].hi, 'El té');
  await call('POST', '/api/lang', { lang: 'hi' });
});

test('연결 시 문장 없는 언어도 설정에 저장하고, 목록에서 빼면 다시 나타나지 않음', async () => {
  assert.ok(JSON.parse(fs.readFileSync(path.join(data, 'config.json'), 'utf8')).langs.includes('si'));
  assert.deepEqual((await mine()).find(x => x.id === 'si'), { id: 'si', today: 0, total: 0 });
  assert.equal((await call('POST', '/api/lang/remove', { lang: 'si' })).status, 200);
  assert.ok(!(await mine()).some(x => x.id === 'si'));
});

test('연동 후 늦게 도착한 빈 언어도 메뉴를 다시 열면 한 번만 추가', async () => {
  fs.writeFileSync(path.join(cloud, 'DailyLanguages', 'tamil.db'), '');
  assert.ok(!(await mine()).some(x => x.id === 'ta'));
  emptyLanguage('tamil.db');
  for (let i = 0; i < 2; i++) assert.equal((await mine()).filter(x => x.id === 'ta').length, 1);
});

test('연동 중에도 내려놓을 때 이 컴퓨터(data)에 최신 사본', async () => {
  assert.equal((await call('POST', `/api/day/${todayStr()}/import`, { text: '물\tपानी' })).status, 200);
  await call('POST', '/api/sync/release', { now: true });
  const d = new DatabaseSync(path.join(data, 'hindi.db'), { readOnly: true });
  try { assert.equal(d.prepare('SELECT COUNT(*) c FROM sentences').get().c, 2); } finally { d.close(); }
});

test('다른 컴퓨터가 쓰는 중이면 423 busy, "여기서 쓰기"로 가져옴', async () => {
  await call('POST', '/api/sync/release', { now: true });
  assert.equal(JSON.parse(fs.readFileSync(lockFile(), 'utf8')).held, false);
  otherLock({ held: true });
  const r = await call('GET', '/api/days');
  assert.equal(r.status, 423);
  assert.equal(r.json.sync.state, 'busy');
  assert.equal(r.json.sync.other.name, 'LAPTOP');
  assert.equal((await call('POST', '/api/sync/takeover')).json.state, 'ok');
  assert.equal((await call('GET', '/api/days')).status, 200);
});

test('다른 컴퓨터가 고친 파일이 아직 안 왔으면 waiting, 오면 열리고 화면 새로 불러오기(reload)', async () => {
  await call('POST', '/api/sync/release', { now: true });
  const mine = hash(dbFile());
  otherLock({ held: false, hash: 'not-yet-arrived' });
  assert.equal((await call('GET', '/api/days')).json.sync.state, 'waiting');
  // "다른 컴퓨터"의 파일이 도착: 내 것과 다른 내용 + 그 지문
  fs.appendFileSync(dbFile(), ''); // 내용 그대로
  const d = new DatabaseSync(dbFile());
  d.exec(`UPDATE sentences SET ko = '노트북에서 고침'`);
  d.close();
  assert.notEqual(hash(dbFile()), mine);
  otherLock({ held: false, hash: hash(dbFile()) });
  const r = await call('GET', '/api/days');
  assert.equal(r.status, 423);
  assert.equal(r.json.sync.state, 'reload');
  const day = (await call('GET', `/api/day/${todayStr()}`)).json;
  assert.equal(day.sentences[0].ko, '노트북에서 고침');
});

test('충돌 사본 알림 · 연결 끊기', async () => {
  fs.writeFileSync(path.join(cloud, 'DailyLanguages', 'hindi (1).db'), '');
  assert.deepEqual((await call('GET', '/api/sync')).json.conflicts, ['hindi (1).db']);
  const r = (await call('POST', '/api/sync/disconnect')).json;
  assert.equal(r.on, false);
  assert.equal((await call('GET', `/api/day/${todayStr()}`)).json.sentences[0].ko, '노트북에서 고침'); // 마지막 기록을 가져옴
  assert.equal(JSON.parse(fs.readFileSync(path.join(data, 'config.json'), 'utf8')).dataDir, undefined);
  // 다른 언어도 동기화 폴더의 마지막 기록을 가져옴
  await call('POST', '/api/lang', { lang: 'es' });
  assert.equal((await call('GET', `/api/day/${todayStr()}`)).json.sentences[0].hi, 'El té');
  await call('POST', '/api/lang', { lang: 'hi' });
});
