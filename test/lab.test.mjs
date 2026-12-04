import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { todayStr } from '../public/shared.js';
import { jump, plan, validMinute } from '../public/lab-plan.js';
import { checkPlan, comparePixels, screens, views, zooms } from '../public/lab-checks.js';

test('화면 검수 조건과 확대 배율별 기준 파일 분리', () => {
  const keys = new Set();
  for (const screen of Object.keys(screens)) for (const view of Object.keys(views))
    for (const zoom of zooms) for (const theme of ['light', 'dark']) {
      const p = checkPlan({ screen, view, zoom, theme }, 'hi');
      assert.ok(Math.abs(p.width * p.scale - screens[screen][0]) <= 1);
      assert.ok(Math.abs(p.height * p.scale - screens[screen][1]) <= 1);
      keys.add(p.key);
    }
  assert.equal(keys.size, Object.keys(screens).length * Object.keys(views).length * zooms.length * 2); // 조건마다 기준 파일 하나
  assert.throws(() => checkPlan({ screen: 'unknown', view: 'today', zoom: 125, theme: 'dark' }, 'hi'));
});

test('화면 변경 비교가 미세한 차이는 무시하고 변경된 픽셀만 표시', () => {
  const a = Uint8ClampedArray.of(0, 0, 0, 255, 25, 30, 50, 255);
  const b = Uint8ClampedArray.of(12, 0, 0, 255, 25, 30, 63, 255);
  const out = new Uint8ClampedArray(8);
  assert.equal(comparePixels(a, a, out), 0);
  assert.equal(comparePixels(a, b, out), 1);
  assert.deepEqual([...out.slice(4)], [220, 16, 95, 255]);
  assert.throws(() => comparePixels(a, b.subarray(4), out));
});

test('시간 여행 날짜 경계와 가상 사용자 참여율', () => {
  assert.equal(jump('2028-01-31T23:59', 'month'), '2028-02-29T23:59');
  assert.equal(jump('2028-12-31T23:59', 'minute'), '2029-01-01T00:00');
  assert.equal(jump('2029-01-01T15:00', 'monday'), '2029-01-08T15:00');
  assert.equal(validMinute('2027-02-29T12:00'), false);
  const result = plan({ preset: 'custom', lang: 'si', days: 100, count: 5, rate: 85 }, new Date());
  assert.equal(new Set(result.dates).size, 85);
  assert.equal(result.total, 425);
});

/** 임시 폴더에 앱을 복사해 서버를 띄우는 도구 (테스트가 끝나면 끄고 지움) */
function tempApp(t) {
  const root = path.resolve(import.meta.dirname, '..');
  const app = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-lab-'));
  const children = [];
  t.after(async () => {
    for (const p of children) if (p.exitCode === null && !p.signalCode) {
      const exited = once(p, 'exit');
      p.kill();
      await exited;
    }
    fs.rmSync(app, { recursive: true, force: true, maxRetries: 5 });
  });
  for (const f of fs.readdirSync(root).filter(f => f.endsWith('.mjs') || f === 'package.json')) {
    fs.copyFileSync(path.join(root, f), path.join(app, f));
  }
  fs.mkdirSync(path.join(app, 'public'));
  for (const f of fs.readdirSync(path.join(root, 'public'), { withFileTypes: true })) {
    if (f.isFile()) fs.copyFileSync(path.join(root, 'public', f.name), path.join(app, 'public', f.name));
  }
  const port = 16000 + Math.floor(Math.random() * 3990);
  /** args: 서버 인자 (--lab 등), offset: port에서 몇 번째 */
  async function start(args, offset, env = {}) {
    const lab = args.includes('--lab');
    const base = 'http://127.0.0.1:' + (port + offset);
    const p = spawn(process.execPath, ['--no-warnings', 'server.mjs', ...args], {
      cwd: app, windowsHide: true, stdio: ['ignore', 'ignore', 'inherit'],
      env: { ...process.env, PORT: String(port + offset), ...env },
    });
    children.push(p);
    const get = url => fetch(base + '/api/' + url);
    for (let i = 0; i < 100; i++) {
      const ping = await get('ping').then(r => r.json()).catch(() => null);
      if (ping?.pid === p.pid) {
        assert.equal(ping.lab, lab);
        const boot = await fetch(base + '/boot.js').then(r => r.text());
        assert.equal(boot.includes('LAB_HEADERS'), lab);
        const headers = lab ? JSON.parse(boot.match(/LAB_HEADERS = (.*);/)[1]) : {};
        const post = (url, body = {}) => fetch(base + '/api/' + url, {
          method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body),
        });
        const refresh = async () => Object.assign(headers, JSON.parse((await fetch(base + '/boot.js').then(r => r.text())).match(/LAB_HEADERS = (.*);/)[1]));
        return { base, ping, get, post, refresh, json: url => get(url).then(r => r.json()) };
      }
      await delay(80);
    }
    assert.fail('서버가 시작되지 않았어요.');
  }
  return { app, start };
}

test('개발실과 일반 앱을 함께 사용하고 초기화해도 일반 기록과 설정은 그대로', async t => {
  const { app, start: run } = tempApp(t);
  const data = path.join(app, 'data');
  const sandbox = path.join(app, 'sandbox');
  const start = lab => run(lab ? ['--lab'] : [], Number(lab), { DAILYHINDI_DATA: data });
  const normal = await start(false);
  assert.equal((await normal.get('lab')).status, 404);
  assert.equal((await normal.post('lab/reset', { confirm: 'new' })).status, 404);
  assert.ok((await normal.post('lang', { lang: 'hi' })).ok);
  assert.equal((await normal.json('days')).guide, false);
  assert.ok((await normal.post('profile', { nickname: '공부', photo: '' })).ok);
  const add = 'day/' + todayStr() + '/import';
  assert.ok((await normal.post(add, { text: '차\tचाय' })).ok);
  const files = () => Object.fromEntries(['config.json', 'profile.json', 'hindi.db'].map(f =>
    [f, fs.readFileSync(path.join(data, f))]));
  const before = files();
  fs.mkdirSync(path.join(sandbox, 'data'), { recursive: true });
  fs.writeFileSync(path.join(sandbox, 'data', 'config.json'), JSON.stringify({ dataDir: data }));
  const lab = await start(true);
  assert.equal((await lab.json('sync')).on, false);
  assert.deepEqual((await lab.json('sync')).candidates.map(c => c.kind), ['lab']);
  assert.equal((await lab.post('sync/pick')).status, 403);
  assert.equal((await lab.json('lab')).language, null);
  assert.equal((await lab.post('lang', { lang: 'hi', first: true, nickname: '가'.repeat(31) })).status, 400);
  assert.equal((await lab.json('lab')).language, null);
  assert.ok((await lab.post('lang', { lang: 'hi', first: true, nickname: '  새싹  ' })).ok);
  assert.equal((await lab.json('profile')).nickname, '새싹');
  assert.equal((await lab.json('days')).guide, true);
  assert.equal((await lab.post('lang', { lang: 'es', first: true, nickname: '복제' })).status, 409);
  assert.ok((await lab.post('guide/done')).ok);
  assert.equal((await lab.json('days')).guide, false);
  for (const url of ['sync/connect', 'sync/preview', 'ai/login', 'ai/chat', 'tts/azure', 'tts/speak', 'audio/1']) {
    assert.equal((await lab.post(url, { path: data })).status, 403, url);
  }
  assert.equal((await lab.get('tts/voices')).status, 403);
  assert.ok((await lab.post('profile', { nickname: '연습', photo: '' })).ok);
  assert.ok((await lab.post(add, { text: '물\tपानी' })).ok);
  assert.equal((await lab.json('lab')).sentences, 1);
  assert.equal((await lab.post('lab/reset')).status, 400);
  assert.ok((await lab.post('lab/reset', { confirm: 'new' })).ok);
  assert.equal((await lab.post('lang', { lang: 'es' })).status, 409);
  const state = await lab.json('lab');
  assert.equal(state.language, null);
  assert.equal(state.nickname, '');
  assert.equal(state.sentences, 0);
  const archive = path.join(sandbox, 'previous');
  const previous = path.join(archive, fs.readdirSync(archive)[0]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(previous, 'profile.json'))).nickname, '연습');
  assert.ok(fs.existsSync(path.join(previous, 'hindi.db')));
  assert.ok(fs.existsSync(path.join(sandbox, 'data', 'pdf')));
  assert.equal((await normal.post('lab/time', { time: null })).status, 404);
  await lab.refresh();
  const change = async (url, body) => {
    const r = await lab.post(url, body);
    assert.equal(r.status, 200, await r.text());
    await lab.refresh();
  };
  const clock = time => change('lab/time', { time });
  const scenario = (preset, extra = {}) => change('lab/reset', { confirm: 'new', scenario: { preset, lang: 'si', ...extra } });
  assert.equal((await lab.post('lab/time', { time: '2027-02-29T20:59' })).status, 400);
  await clock('2028-02-29T20:59');
  await scenario('week');
  assert.equal((await normal.get('lab/snapshots')).status, 404);
  assert.equal((await normal.post('lab/save', { name: '일반' })).status, 404);
  assert.equal((await lab.post('lab/save', { name: '  ' })).status, 400);
  const pdf = path.join(sandbox, 'data', 'pdf', 'exercise.pdf');
  fs.writeFileSync(pdf, 'exercise');
  const saved = await lab.post('lab/save', { name: '윤년 7일째', settings: { theme: 'dark', unknown: 'ignore' } }).then(r => r.json());
  const list = async () => (await lab.json('lab/snapshots')).items;
  assert.equal((await list()).find(s => s.id === saved.id).sentences, 35);
  assert.equal((await list()).filter(s => s.auto).length, 2);
  await scenario('first', { lang: 'es' });
  const restore = id => lab.post('lab/reset', { confirm: 'new', restore: id });
  assert.equal((await restore('unknown')).status, 400);
  assert.equal((await lab.json('lab')).sentences, 2);
  const restored = await restore(saved.id);
  assert.equal(restored.status, 200);
  assert.deepEqual((await restored.json()).settings, { theme: 'dark' });
  await lab.refresh();
  assert.equal(fs.readFileSync(pdf, 'utf8'), 'exercise');
  assert.equal((await lab.json('days')).stats.streak, 7);
  assert.equal((await lab.json('lab')).lang, 'si');
  const back = (await list()).find(s => s.name === '불러오기 전');
  assert.equal((await restore(back.id)).status, 200);
  await lab.refresh();
  assert.equal((await lab.json('lab')).lang, 'es');
  assert.equal((await restore(saved.id)).status, 200);
  await lab.refresh();
  assert.equal((await lab.post('lab/remove', { id: saved.id })).status, 400);
  assert.ok((await lab.post('lab/remove', { id: saved.id, confirm: 'remove' })).ok);
  assert.equal((await list()).some(s => s.id === saved.id), false);
  assert.equal((await restore(saved.id)).status, 400);
  assert.equal((await lab.json('lab')).time, '2028-02-29T20:59');
  const next = 'day/2028-03-01/import';
  const five = { text: Array(5).fill('물\tවතුර').join('\n') };
  assert.equal((await lab.post(next, five)).status, 400);
  await clock('2028-02-29T21:00');
  assert.ok((await lab.post(next, five)).ok);
  await clock('2028-03-01T00:00');
  assert.equal((await lab.json('days')).stats.streak, 8);
  await clock('2028-03-03T00:00');
  assert.ok((await lab.post('day/2028-03-02/import', five)).ok);
  assert.equal((await lab.json('days')).stats.streak, 0);
  await scenario('year');
  assert.equal((await lab.json('days')).stats.streak, 365);
  assert.equal((await lab.json('lab')).sentences, 1825);
  await scenario('return');
  const stats = (await lab.json('days')).stats;
  assert.equal(stats.streak, 0);
  assert.equal(stats.best, 60);
  await scenario('multi');
  assert.equal((await lab.json('lab')).sentences, 600);
  await scenario('large', { lang: 'ta' });
  assert.equal((await lab.json('lab')).sentences, 5000);
  assert.ok((await lab.json('days')).stats.words > 2000);
  await scenario('custom', { days: 100, count: 5, rate: 85, notes: false, vocab: false, tags: false });
  assert.equal((await lab.json('days')).stats.words, 0);
  assert.equal((await lab.json('lab')).sentences, 425);
  await scenario('profile');
  assert.equal((await lab.json('days')).guide, true);
  assert.equal((await lab.json('lab')).nickname, '연습생');
  await scenario('stress');
  const qa = { screen: 'laptop', view: 'today', zoom: 100, theme: 'dark', action: 'before' };
  assert.equal((await normal.post('lab/check', qa)).status, 404);
  assert.equal((await lab.post('lab/check', qa)).status, 404);
  assert.equal((await lab.post('lab/check', { ...qa, action: 'save' })).status, 409);
  assert.equal((await lab.post('lab/check', { ...qa, zoom: 999 })).status, 400);
  assert.equal((await lab.json('lab')).nickname.length, 30);
  assert.equal((await lab.json('lab')).sentences, 50);
  const day = await lab.json('day/2028-03-03');
  assert.equal(day.sentences[0].hi.length, 2000);
  assert.match(day.sentences[1].hi, /हिन्दी.*Qué.*සිංහල.*தமிழ்/);
  assert.ok(day.sentences[2].note.length > 1000);
  assert.equal(new Set((await lab.json('vocab')).items.flatMap(item => item.tags)).size, 300);
  await scenario('fresh');
  assert.equal((await lab.json('lab')).language, null);
  assert.equal((await lab.json('lab')).time, '2028-03-03T00:00');
  await clock(null);
  assert.equal((await lab.json('lab')).fixed, false);
  assert.deepEqual(files(), before);
  assert.equal((await normal.json('profile')).nickname, '공부');
});

test('개발실 컴퓨터 A·B는 연습 드라이브로만 연동하고 한 번에 한쪽만 씀', async t => {
  const { app, start } = tempApp(t);
  const drive = path.join(app, 'sandbox', 'drive');
  const a = await start(['--lab'], 0);
  const b = await start(['--lab', '--pc=b'], 1);
  assert.equal(a.ping.pc, null);
  assert.equal(b.ping.pc, 'b');
  assert.ok(fs.existsSync(path.join(app, 'sandbox', 'pc-b', 'data', 'config.json')));
  const { candidates } = await a.json('sync');
  assert.deepEqual(candidates, [{ kind: 'lab', label: '연습 드라이브', path: drive }]);
  assert.ok((await a.post('lang', { lang: 'hi', first: true })).ok);
  const today = 'day/' + todayStr();
  assert.ok((await a.post(today + '/import', { text: '물\tपानी' })).ok);
  assert.ok((await a.post('prefs', { set: { theme: 'dark' } })).ok);
  // 연습 드라이브 밖, 드라이브 안의 연결된 폴더(정션)로 밖을 가리키는 것도 거절
  const outside = path.join(app, 'outside');
  fs.mkdirSync(outside);
  fs.symlinkSync(outside, path.join(drive, 'link'), 'junction');
  for (const p of [outside, path.join(app, 'sandbox'), path.join(drive, 'link'), path.join(drive, '..', 'data')]) {
    assert.equal((await a.post('sync/preview', { path: p })).status, 403, p);
    assert.equal((await a.post('sync/connect', { path: p, use: 'here' })).status, 403, p);
  }
  fs.unlinkSync(path.join(drive, 'link'));
  assert.equal((await a.post('sync/preview', { path: drive }).then(r => r.json())).target, path.join(drive, 'DailyLanguages'));
  assert.ok((await a.post('sync/connect', { path: drive, use: 'here' })).ok);
  assert.equal((await a.json('lab')).synced, true);
  assert.equal((await a.post('lab/save', { name: '연동 중' })).status, 409);
  assert.equal((await a.post('lab/drive/clear', { confirm: 'clear' })).status, 409);
  // 창을 닫을 때 보내는 것(sendBeacon)은 개발실 헤더 없이도 받음
  const bye = await fetch(a.base + '/api/sync/release', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"now":true}' });
  assert.equal(bye.status, 200);
  // 컴퓨터 B: 드라이브의 기록을 받아서 씀 → 그동안 A는 사용 중
  assert.ok((await b.post('lang', { lang: 'hi', first: true })).ok);
  assert.ok((await b.post('sync/connect', { path: drive, use: 'there' })).ok);
  assert.deepEqual((await b.json(today)).sentences.map(s => s.hi), ['पानी']);
  assert.ok((await b.post(today + '/import', { text: '차\tचाय' })).ok);
  assert.equal((await b.json('prefs')).prefs.theme, 'dark'); // 설정도 연습 드라이브로
  const busy = await a.get(today);
  assert.equal(busy.status, 423);
  assert.equal((await busy.json()).sync.state, 'busy');
  // B가 내려놓으면 A가 이어받음 (그 사이 바뀌었으니 한 번 새로 읽으라고 알림)
  assert.ok((await b.post('sync/release', { now: true })).ok);
  assert.equal((await a.get(today).then(r => r.json())).sync.state, 'reload');
  assert.deepEqual((await a.json(today)).sentences.map(s => s.hi), ['पानी', 'चाय']);
  // 다른 컴퓨터가 연결돼 있으면 드라이브를 비우지 않음
  assert.ok((await a.post('lab/reset', { confirm: 'new' })).ok);
  await a.refresh();
  assert.equal((await a.json('lab')).synced, false);
  assert.equal((await a.post('lab/drive/clear', { confirm: 'clear' })).status, 409);
  assert.ok((await b.post('sync/disconnect')).ok);
  assert.ok((await b.post('lab/drive/clear', { confirm: 'clear' })).ok);
  assert.deepEqual(fs.readdirSync(drive), []);
  assert.equal(fs.readdirSync(path.join(app, 'sandbox', 'removed')).length, 1);
  assert.deepEqual((await b.json(today)).sentences.map(s => s.hi), ['पानी', 'चाय']);
});
