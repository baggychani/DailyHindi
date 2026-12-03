// 소리(TTS) 테스트 — 가짜 Azure·Google 서버로 앱 서버를 띄움 (진짜 키·인터넷 안 씀)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chunks, cleanText } from '../tts.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// 다른 테스트 파일과 겹치지 않는 포트 (server 5300대·sync 5900대·safety 6000~6899·lang 6900대·ai 7100~7999·update 8100~8499)
const PORT = 9100 + Math.floor(Math.random() * 300);
const FPORT = PORT + 400;
const B = `http://127.0.0.1:${PORT}`;
const FAKE = `http://127.0.0.1:${FPORT}`;
const KEY = 'a'.repeat(28) + 'WXYZ';
const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(300, 7)]);
let dir, proc, fake;

// ── 가짜 Azure (/{region}/cognitiveservices/…) · Google (/translate_tts)
const F = { azure: [], google: [] };
const body = async (req) => { let s = ''; for await (const c of req) s += c; return s; };
function fakeServer() {
  return http.createServer(async (req, res) => {
    const u = new URL(req.url, FAKE);
    const az = /^\/([a-z0-9]+)\/cognitiveservices\/(v1|voices\/list)$/.exec(u.pathname);
    if (az) {
      if (req.headers['ocp-apim-subscription-key'] !== KEY || az[1] !== 'koreacentral') { res.writeHead(401); return res.end(); }
      if (az[2] === 'voices/list') {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify([
          { ShortName: 'hi-IN-SwaraNeural', LocalName: 'स्वरा', Gender: 'Female', Locale: 'hi-IN' },
          { ShortName: 'hi-IN-MadhurNeural', LocalName: 'मधुर', Gender: 'Male', Locale: 'hi-IN' },
          { ShortName: 'es-ES-ElviraNeural', LocalName: 'Elvira', Gender: 'Female', Locale: 'es-ES' },
        ]));
      }
      F.azure.push({ ssml: await body(req), format: req.headers['x-microsoft-outputformat'] });
      res.writeHead(200, { 'content-type': 'audio/mpeg' });
      return res.end(MP3);
    }
    if (u.pathname === '/translate_tts') {
      F.google.push(Object.fromEntries(u.searchParams));
      res.writeHead(200, { 'content-type': 'audio/mpeg' });
      return res.end(Buffer.concat([MP3, Buffer.from(u.searchParams.get('idx'))]));
    }
    res.writeHead(404); res.end();
  });
}

const call = async (method, url, b) => {
  const r = await fetch(B + url, { method, headers: { 'content-type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) });
  const buf = Buffer.from(await r.arrayBuffer());
  let json = null;
  try { json = JSON.parse(buf.toString('utf8')); } catch {}
  return { status: r.status, json, text: buf.toString('utf8'), buf, headers: r.headers };
};
const ok = async (...a) => { const r = await call(...a); assert.equal(r.status, 200, `${a[0]} ${a[1]} → ${r.status} ${r.text}`); return r; };
const speak = (text, extra = {}) => call('POST', '/api/tts/speak', { text, lang: 'hi', ...extra });

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dailyhindi-tts-'));
  fake = fakeServer();
  await new Promise((r) => fake.listen(FPORT, '127.0.0.1', r));
  proc = spawn(process.execPath, ['--no-warnings', 'server.mjs'], {
    cwd: ROOT, stdio: 'ignore',
    env: { ...process.env, PORT: String(PORT), DAILYHINDI_DATA: dir, DAILYHINDI_TTS_AZURE: `${FAKE}/{region}`, DAILYHINDI_TTS_GOOGLE: FAKE, DAILYHINDI_TTS_PER_MIN: '12' },
  });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(B + '/api/ping')).ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('test server did not start');
});
after(() => {
  proc?.kill();
  fake?.close();
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
});

test('글 나누기: 200자 이하 조각, 문장 끝 → 쉼표 → 공백 순으로', () => {
  assert.deepEqual(chunks('짧은 글'), ['짧은 글']);
  const s = 'मुझे चाय पसंद है। '.repeat(20).trim();
  const parts = chunks(s);
  assert.ok(parts.length > 1 && parts.every((p) => p.length <= 200));
  assert.ok(parts.slice(0, -1).every((p) => p.endsWith('।')));
  assert.equal(parts.join(' '), s);
  assert.ok(chunks('x'.repeat(450)).every((p) => p.length <= 200)); // 끊을 곳이 없어도
  assert.equal(cleanText('  a \n b  '), 'a b');
});

test('기본은 브라우저 음성 · 서버는 브라우저 음성을 만들지 않음', async () => {
  const st = (await ok('GET', '/api/tts?lang=hi')).json;
  assert.equal(st.provider, 'browser');
  assert.deepEqual(st.lang, { id: 'hi', locale: 'hi-IN' });
  assert.equal(st.azure.voice, 'hi-IN-SwaraNeural');
  assert.equal((await speak('नमस्ते')).status, 400);
});

test('Azure 키: 화면에는 끝 4자리만 · 지역·키·음성 형식 검사 (주소에 끼워 다른 서버로 새지 않게)', async () => {
  assert.equal((await call('PUT', '/api/tts', { azure: { region: 'evil.com/x' } })).status, 400);
  assert.equal((await call('PUT', '/api/tts', { azure: { region: 'a@b' } })).status, 400);
  assert.equal((await call('PUT', '/api/tts', { azure: { key: 'short' } })).status, 400);
  assert.equal((await call('PUT', '/api/tts', { provider: 'nope' })).status, 400);
  assert.equal((await call('PUT', '/api/tts', { rate: 7 })).status, 400);
  const st = (await ok('PUT', '/api/tts', { lang: 'hi', provider: 'azure', rate: -20, azure: { region: 'KoreaCentral', key: KEY } })).json;
  assert.deepEqual([st.provider, st.rate, st.azure.region, st.azure.hasKey, st.azure.keyTail], ['azure', -20, 'koreacentral', true, 'WXYZ']);
  assert.ok(!JSON.stringify(st).includes(KEY));
  assert.ok(!(await call('GET', '/api/tts')).text.includes(KEY));
  // 다른 언어 음성은 이 언어에 못 넣음 · 이상한 이름 거절
  assert.equal((await call('PUT', '/api/tts', { lang: 'hi', azure: { voice: 'es-ES-ElviraNeural' } })).status, 400);
  assert.equal((await call('PUT', '/api/tts', { lang: 'hi', azure: { voice: 'hi-IN-x"/><evil' } })).status, 400);
  assert.equal((await ok('PUT', '/api/tts', { lang: 'hi', azure: { voice: 'hi-IN-MadhurNeural' } })).json.azure.voice, 'hi-IN-MadhurNeural');
  // 키는 data/tts.json 에만
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'tts.json'), 'utf8')).azure.key, KEY);
});

test('Azure 음성 목록: 이 언어 것만', async () => {
  const { voices } = (await ok('GET', '/api/tts/voices?lang=hi')).json;
  assert.deepEqual(voices.map((v) => v.id), ['hi-IN-SwaraNeural', 'hi-IN-MadhurNeural']);
});

test('Azure 읽기: SSML(음성·빠르기, 글자는 이스케이프) → MP3, 같은 글은 보관한 것을 씀', async () => {
  const n = F.azure.length;
  const r = await ok('POST', '/api/tts/speak', { text: ' मुझे  <चाय> & "पसंद" ', lang: 'hi' });
  assert.equal(r.headers.get('content-type'), 'audio/mpeg');
  assert.equal(r.headers.get('x-tts-cached'), '0');
  assert.deepEqual(r.buf, MP3);
  const { ssml, format } = F.azure.at(-1);
  assert.match(ssml, /xml:lang="hi-IN"/);
  assert.match(ssml, /<voice name="hi-IN-MadhurNeural"><prosody rate="-20%">मुझे &lt;चाय&gt; &amp; &quot;पसंद&quot;<\/prosody>/);
  assert.match(format, /mp3/);
  const again = await ok('POST', '/api/tts/speak', { text: 'मुझे <चाय> & "पसंद"', lang: 'hi' }); // 공백만 달라도 같은 글
  assert.equal(again.headers.get('x-tts-cached'), '1');
  assert.equal(F.azure.length, n + 1);
  assert.ok((await ok('GET', '/api/tts')).json.cache.files >= 1);
});

test('Google 읽기: 긴 글은 나눠 받아 이어 붙임 · 키 없음', async () => {
  const long = 'मुझे सुबह की चाय बहुत पसंद है। '.repeat(12).trim();
  const r = await ok('POST', '/api/tts/speak', { text: long, lang: 'hi', provider: 'google' });
  const got = F.google.slice(-chunks(long).length);
  assert.ok(got.length > 1);
  assert.deepEqual(got.map((g) => g.tl), got.map(() => 'hi'));
  assert.deepEqual(got.map((g) => Number(g.idx)), got.map((_, i) => i));
  assert.equal(r.buf.length, got.reduce((s, g) => s + MP3.length + String(g.idx).length, 0));
});

test('읽을 글: 비었거나 너무 길면 거절 · 키가 틀리면 안내', async () => {
  assert.equal((await speak('   ')).status, 400);
  assert.equal((await speak('x'.repeat(1001))).status, 400);
  await ok('PUT', '/api/tts', { azure: { key: 'b'.repeat(32) } });
  const bad = await speak('नया वाक्य');
  assert.equal(bad.status, 401);
  assert.match(bad.text, /키나 지역/);
  await ok('PUT', '/api/tts', { azure: { key: KEY } });
});

test('남용 막기: 새로 만드는 요청은 1분에 정해진 수까지 (보관된 소리는 제한 없음)', async () => {
  const st = [];
  for (let i = 0; i < 15 && !st.includes(429); i++) st.push((await speak(`वाक्य ${i}`)).status);
  assert.ok(st.includes(429), JSON.stringify(st));
  assert.equal((await speak('मुझे <चाय> & "पसंद"')).status, 200); // 보관된 것
  assert.equal((await ok('DELETE', '/api/tts/cache')).json.ok, true);
  assert.equal((await ok('GET', '/api/tts')).json.cache.files, 0);
});

test('소리: 다른 사이트에서 시키는 요청은 거절 (키로 요금이 나가지 않게)', async () => {
  const r = await fetch(B + '/api/tts/speak', {
    method: 'POST', body: JSON.stringify({ text: 'x' }),
    headers: { 'content-type': 'application/json', origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
  });
  assert.equal(r.status, 403);
});
