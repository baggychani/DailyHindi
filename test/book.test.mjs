import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bookProgress, bookHTML } from '../public/book.js';
import { recordStep } from '../public/lab-ux.js';
import { LANGS } from '../public/lang.js';
import { parsePaste } from '../public/shared.js';
import { stage } from '../stage.mjs';

test('교재는 오늘까지의 문장만 월별로 모으고 쉬었던 날짜를 센다', () => {
  const rows = [{ date: '2028-01-31', n: 1 }, { date: '2028-03-01', n: 5 }, { date: '2028-02-21', n: 5 }];
  const p = bookProgress(rows, '2028-02-29');
  assert.deepEqual([...p.months.keys()], ['2028-02', '2028-01']);
  assert.deepEqual([p.total, p.complete, p.next, p.gap], [6, 1, 25, 7]);
  assert.equal(bookProgress([], '2028-02-29').next, 1);
  assert.equal(bookProgress([{ date: '2028-02-29', n: 1825 }], '2028-02-29').next, 2000);
});
test('모든 언어의 첫 예문과 교재 제목', () => {
  for (const lang of Object.values(LANGS)) {
    const rows = parsePaste(lang.ex.ko + '\t' + lang.ex.sent);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].hi, lang.ex.sent);
    const html = bookHTML(lang, [], { words: 0 }, '<테스트>');
    assert.ok(html.includes('&lt;테스트&gt;'));
    assert.ok(html.includes('book-tour'));
  }
});
test('사용 흐름 기록은 동의한 동안 허용된 동작의 첫 소요 시간만 저장', () => {
  const s = { active: false, start: 1000, times: {} };
  assert.equal(recordStep(s, 'word', 2000), false);
  s.active = true;
  assert.equal(recordStep(s, 'word', 3700), true);
  assert.equal(recordStep(s, 'word', 8000), false);
  assert.equal(recordStep(s, '임의 입력', 9000), false);
  assert.deepEqual(s.times, { word: 3 });
});
test('배포 검수 복사본은 앱 코드만 포함하고 원본이 바뀌면 별도 버전 생성', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-stage-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  const src = path.resolve(import.meta.dirname, '..');
  for (const f of fs.readdirSync(src).filter(f => /\.mjs$|^package.json$|^launch.ps1$/.test(f))) fs.copyFileSync(path.join(src, f), path.join(root, f));
  fs.mkdirSync(path.join(root, 'public'));
  for (const f of ['app.js','book.js','index.html']) fs.copyFileSync(path.join(src,'public',f), path.join(root,'public',f));
  fs.mkdirSync(path.join(root, 'data'));
  fs.writeFileSync(path.join(root, 'data', 'profile.json'), '{}');
  const a = stage(root);
  assert.equal(stage(root), a);
  assert.equal(fs.existsSync(path.join(a,'data')), false);
  assert.equal(fs.existsSync(path.join(a,'sandbox')), false);
  assert.ok(fs.existsSync(path.join(a,'public','book.js')));
  // 맨 위 .mjs가 불러오는 맨 위 .mjs는 복사본에도 있어야 함 (없으면 검수 서버가 켜지지 않음)
  for (const f of fs.readdirSync(a).filter(f => f.endsWith('.mjs')))
    for (const [, dep] of fs.readFileSync(path.join(a, f), 'utf8').matchAll(/from '\.\/([^/']+\.mjs)'/g))
      assert.ok(fs.existsSync(path.join(a, dep)), `${f} → ${dep}`);
  fs.appendFileSync(path.join(root,'public','book.js'), '\n');
  assert.notEqual(stage(root), a);
});
