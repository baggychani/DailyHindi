// ChatGPT 연결 테스트 — 가짜 OpenAI 서버(로그인·토큰·모델·답)로 앱 서버를 띄움 (진짜 계정·인터넷 안 씀)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// 다른 테스트 파일과 겹치지 않는 포트 (server 5300대·sync 5900대·safety 6000~6899·lang 6900대)
const PORT = 7100 + Math.floor(Math.random() * 400);
const FPORT = PORT + 500;
const B = `http://127.0.0.1:${PORT}`;
const ISSUER = `http://127.0.0.1:${FPORT}`;
let dir, proc, fake;

// ── 가짜 OpenAI
const F = {
  codes: new Map(), // code → { challenge, nonce }
  access: null, refresh: null, n: 0, refreshCount: 0, refreshDead: false, limit: false,
  lastResponses: null, revoked: null, tokenCalls: [],
};
const jwt = (o) => `e30.${Buffer.from(JSON.stringify(o)).toString('base64url')}.sig`;
const form = async (req) => { let s = ''; for await (const c of req) s += c; return Object.fromEntries(new URLSearchParams(s)); };
const jsonBody = async (req) => { let s = ''; for await (const c of req) s += c; return JSON.parse(s); };
const send = (res, status, obj) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
const issue = () => { F.n++; F.access = `acc-${F.n}`; F.refresh = `ref-${F.n}`; };
function fakeServer() {
  return http.createServer(async (req, res) => {
    const u = new URL(req.url, ISSUER);
    if (u.pathname === '/.well-known/openid-configuration')
      return send(res, 200, { issuer: ISSUER, authorization_endpoint: `${ISSUER}/authorize`, token_endpoint: `${ISSUER}/token`, revocation_endpoint: `${ISSUER}/revoke` });
    if (u.pathname === '/token') {
      const b = await form(req);
      F.tokenCalls.push(b);
      if (b.resource !== 'https://api.openai.com/v1') return send(res, 400, { error: 'invalid_target' });
      if (b.grant_type === 'authorization_code') {
        const c = F.codes.get(b.code);
        F.codes.delete(b.code);
        const ok = c && createHash('sha256').update(b.code_verifier).digest('base64url') === c.challenge
          && b.client_id === 'issued-abc' && b.redirect_uri === `http://127.0.0.1:${PORT}/auth/callback`;
        if (!ok) return send(res, 400, { error: 'invalid_grant' });
        issue();
        return send(res, 200, { access_token: F.access, refresh_token: F.refresh, id_token: jwt({ sub: 'user-1', name: '배기찬', email: 'me@example.com', nonce: c.nonce }), token_type: 'Bearer', expires_in: 3600, scope: 'openid' });
      }
      if (b.grant_type === 'refresh_token') {
        F.refreshCount++;
        if (F.hold) { F.held = true; await F.hold; } // 새로 받기를 잠깐 붙잡아 둠 (그 사이 로그아웃)
        if (F.refreshDead || b.refresh_token !== F.refresh || b.client_id !== 'issued-abc') return send(res, 400, { error: 'invalid_grant' });
        issue();
        return send(res, 200, { access_token: F.access, refresh_token: F.refresh, expires_in: 3600 });
      }
      return send(res, 400, { error: 'unsupported_grant_type' });
    }
    if (u.pathname === '/revoke') { F.revoked = await form(req); res.writeHead(200); return res.end(); }
    if (u.pathname.startsWith('/v1/')) {
      if (req.headers.authorization !== `Bearer ${F.access}`) return send(res, 401, { detail: 'bad token' });
      if (u.pathname === '/v1/models')
        return send(res, 200, { models: [
          { slug: 'gpt-a', display_name: 'GPT A', visibility: 'list' },
          { slug: 'gpt-hidden', display_name: 'Hidden', visibility: 'hide' },
          { slug: 'gpt-b', display_name: 'GPT B', visibility: 'list', default_reasoning_level: 'low', supported_reasoning_levels: [{ effort: 'low', description: 'x' }, { effort: 'medium' }, { effort: 'high' }] },
        ] });
      if (u.pathname === '/v1/responses' && req.method === 'POST') {
        F.lastResponses = await jsonBody(req);
        if (F.limit) return send(res, 429, { error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'limit' } });
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const ev = (o) => res.write(`event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`);
        ev({ type: 'response.created', response: { id: 'r1' } });
        ev({ type: 'response.output_text.delta', delta: 'नमस्ते ' });
        ev({ type: 'response.output_text.delta', delta: '안녕' });
        ev({ type: 'response.completed', response: { id: 'r1' } });
        return res.end();
      }
    }
    send(res, 404, { detail: 'not found' });
  });
}

// ── 앱 서버
const call = async (method, url, body, headers = {}) => {
  const r = await fetch(B + url, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
};
const ok = async (...a) => { const r = await call(...a); assert.equal(r.status, 200, `${a[0]} ${a[1]} → ${r.status} ${r.text}`); return r.json; };
const lines = (text) => text.trim().split('\n').map((l) => JSON.parse(l));
const ask = (input) => call('POST', '/api/ai/chat', { instructions: '너는 힌디어 선생님이야.', input });

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dailyhindi-ai-'));
  fake = fakeServer();
  await new Promise((r) => fake.listen(FPORT, '127.0.0.1', r));
  proc = spawn(process.execPath, ['--no-warnings', 'server.mjs'], {
    cwd: ROOT, stdio: 'ignore',
    env: { ...process.env, PORT: String(PORT), DAILYHINDI_DATA: dir, DAILYHINDI_AI_ISSUER: ISSUER, DAILYHINDI_AI_API: `${ISSUER}/v1` },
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

/** 로그인 시작 → (사용자가 OpenAI 화면에서 허락) → 돌아오는 주소 호출. clientId: 처음 등록 때 OpenAI가 붙여 주는 값 */
async function login({ clientId = 'issued-abc', tamper = false } = {}) {
  const { url } = await ok('POST', '/api/ai/login', {});
  const u = new URL(url);
  const q = Object.fromEntries(u.searchParams);
  const code = `code-${Math.random()}`;
  F.codes.set(code, { challenge: q.code_challenge, nonce: q.nonce });
  const back = new URLSearchParams({ code, state: tamper ? 'other-state' : q.state, ...(clientId ? { client_id: clientId } : {}) });
  const r = await fetch(`${B}/auth/callback?${back}`, { headers: { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' } });
  return { q, u, status: r.status, html: await r.text() };
}

test('처음 로그인: 요청 주소의 값들 · 돌아오면 연결 · 토큰은 화면에 안 보냄', async () => {
  assert.equal((await ok('GET', '/api/ai')).connected, false);
  const { q, u, status, html } = await login();
  assert.equal(`${u.origin}${u.pathname}`, `${ISSUER}/authorize`);
  assert.equal(q.client_id, 'dynamic_agent_client');
  assert.equal(q.agent_name_hint, 'DailyLanguages');
  assert.match(q.ext_agent_host_id, /^urn:uuid:[0-9a-f-]{36}$/);
  assert.equal(q.redirect_uri, `http://127.0.0.1:${PORT}/auth/callback`);
  assert.equal(q.scope, 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct');
  assert.equal(q.resource, 'https://api.openai.com/v1');
  assert.equal(q.response_type, 'code');
  assert.equal(q.code_challenge_method, 'S256');
  assert.ok(q.state && q.nonce && q.code_challenge);
  assert.equal(status, 200, html);
  assert.match(html, /연결됐어요/);

  const s = await ok('GET', '/api/ai');
  assert.deepEqual([s.connected, s.email, s.name], [true, 'me@example.com', '배기찬']);
  assert.ok(!JSON.stringify(s).includes(F.access) && !JSON.stringify(s).includes(F.refresh), '토큰이 화면으로 나가면 안 됨');
  // 토큰은 data/chatgpt.json 에만, 설정 파일(config.json)에는 없음. Windows에서는 암호화(DPAPI 금고)라 글자로 안 보임
  const raw = fs.readFileSync(path.join(dir, 'chatgpt.json'), 'utf8'), saved = JSON.parse(raw);
  if (process.platform === 'win32') {
    assert.match(saved.tokens.$enc, /^v1./);
    assert.ok(!raw.includes(F.access) && !raw.includes(F.refresh));
    assert.ok(fs.existsSync(path.join(dir, 'secret.key')));
  } else assert.equal(saved.tokens.access, F.access);
  assert.equal(saved.clientId, 'issued-abc');
  assert.ok(!fs.readFileSync(path.join(dir, 'config.json'), 'utf8').includes(F.access));
});

test('돌아오는 주소: 앱이 시작하지 않은 로그인 · 취소는 거절', async () => {
  const before = F.access;
  const bad = await login({ tamper: true });
  assert.equal(bad.status, 400);
  assert.equal(F.access, before);
  const r = await fetch(`${B}/auth/callback?error=access_denied&state=nope`);
  assert.equal(r.status, 400);
  assert.equal((await ok('GET', '/api/ai')).connected, true);
});

test('모델 목록: 숨긴 모델 빼고 서버 순서대로 · 고른 모델 저장', async () => {
  const m = await ok('GET', '/api/ai/models');
  assert.deepEqual(m.models.map((x) => x.id), ['gpt-a', 'gpt-b']);
  assert.equal(m.model, 'gpt-a');
  assert.equal((await ok('PUT', '/api/ai/model', { model: 'gpt-b' })).model, 'gpt-b');
  assert.equal((await call('PUT', '/api/ai/model', { model: 'bad model!' })).status, 400);
  // 생각 깊이: 모델마다 받는 단계와 기본값
  assert.deepEqual([m.models[0].efforts, m.models[0].defaultEffort], [[], null]);
  assert.deepEqual([m.models[1].efforts, m.models[1].defaultEffort], [['low', 'medium', 'high'], 'low']);
  assert.equal(m.effort, '');
  assert.equal((await ok('PUT', '/api/ai/effort', { effort: 'high' })).effort, 'high');
  assert.equal((await ok('GET', '/api/ai/models')).effort, 'high');
  assert.equal((await call('PUT', '/api/ai/effort', { effort: 'High!' })).status, 400);
});

test('질문 → 조각조각 답 · OpenAI로 보내는 내용', async () => {
  const r = await ask([{ role: 'user', text: 'चाय 성별?' }, { role: 'assistant', text: '여성' }, { role: 'user', text: '예문도' }]);
  assert.equal(r.status, 200);
  const ls = lines(r.text);
  assert.equal(ls.filter((l) => l.d).map((l) => l.d).join(''), 'नमस्ते 안녕');
  assert.deepEqual(ls.at(-1), { done: true, model: 'gpt-b' });
  const b = F.lastResponses;
  assert.deepEqual([b.model, b.store, b.stream, b.instructions], ['gpt-b', false, true, '너는 힌디어 선생님이야.']);
  assert.deepEqual(b.input, [{ role: 'user', content: 'चाय 성별?' }, { role: 'assistant', content: '여성' }, { role: 'user', content: '예문도' }]);
  assert.ok(!('temperature' in b) && !('previous_response_id' in b));
  assert.deepEqual(b.reasoning, { effort: 'high' }); // 고른 생각 깊이
});

test('생각 깊이: 모델이 안 받는 단계면 보내지 않음(모델 기본값) · 기본으로 돌리면 안 보냄', async () => {
  await ok('PUT', '/api/ai/effort', { effort: 'ultra' }); // gpt-b는 ultra를 안 받음
  await ask([{ role: 'user', text: 'a' }]);
  assert.ok(!('reasoning' in F.lastResponses));
  await ok('PUT', '/api/ai/effort', { effort: 'medium' });
  await ask([{ role: 'user', text: 'b' }]);
  assert.deepEqual(F.lastResponses.reasoning, { effort: 'medium' });
  assert.equal((await ok('PUT', '/api/ai/effort', { effort: '' })).effort, '');
  await ask([{ role: 'user', text: 'c' }]);
  assert.ok(!('reasoning' in F.lastResponses));
});

test('질문: 다른 사이트의 요청 · 잘못된 대화는 거절', async () => {
  const evil = await call('POST', '/api/ai/chat', { instructions: 'x', input: [{ role: 'user', text: 'hi' }] }, { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' });
  assert.equal(evil.status, 403);
  assert.equal((await ask([{ role: 'assistant', text: '답' }])).status, 400);
  assert.equal((await ask([{ role: 'system', text: 'x' }])).status, 400);
  assert.equal((await call('POST', '/api/ai/chat', { input: [{ role: 'user', text: 'hi' }] })).status, 400);
});

test('토큰이 거절되면 한 번 새로 받아서 다시', async () => {
  const n = F.refreshCount;
  F.access = 'rotated-away'; // OpenAI 쪽에서 지금 토큰을 더 이상 안 받음
  const ls = lines((await ask([{ role: 'user', text: '다시' }])).text);
  assert.equal(ls.at(-1).done, true);
  assert.equal(F.refreshCount, n + 1);
});

test('사용 한도 → limit 안내', async () => {
  F.limit = true;
  const ls = lines((await ask([{ role: 'user', text: '또' }])).text);
  F.limit = false;
  assert.equal(ls.at(-1).code, 'limit');
  assert.match(ls.at(-1).error, /한도/);
  assert.equal((await ok('GET', '/api/ai')).connected, true);
});

test('새로 받기도 거절(연결 해제됨) → 로그아웃 상태로, 다시 로그인은 발급받은 client_id로', async () => {
  F.access = 'gone';
  F.refreshDead = true;
  const ls = lines((await ask([{ role: 'user', text: '안녕' }])).text);
  F.refreshDead = false;
  assert.equal(ls.at(-1).code, 'login');
  assert.equal((await ok('GET', '/api/ai')).connected, false);
  const again = await login({ clientId: null }); // 다시 로그인할 때는 OpenAI가 client_id를 안 붙일 수 있음
  assert.equal(again.q.client_id, 'issued-abc');
  assert.ok(!('agent_name_hint' in again.q));
  assert.equal(again.status, 200, again.html);
  assert.equal((await ok('GET', '/api/ai')).connected, true);
});

test('토큰을 새로 받는 중에 로그아웃하면 늦게 온 토큰으로 다시 로그인되지 않음', async () => {
  let release;
  F.hold = new Promise((r) => { release = r; });
  F.held = false;
  F.access = 'expired-now';
  const asking = ask([{ role: 'user', text: '느린 갱신' }]);
  for (let i = 0; i < 100 && !F.held; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(F.held, true);
  assert.equal((await ok('POST', '/api/ai/logout', {})).connected, false);
  F.hold = null;
  release();
  assert.equal(lines((await asking).text).at(-1).code, 'login');
  assert.equal((await ok('GET', '/api/ai')).connected, false);
  assert.ok(!JSON.parse(fs.readFileSync(path.join(dir, 'chatgpt.json'), 'utf8')).tokens);
  assert.equal((await login()).status, 200); // 다음 테스트를 위해 다시 로그인
  assert.equal((await ok('GET', '/api/ai')).connected, true);
});

test('로그아웃: OpenAI에 알리고 토큰 지움 (등록 정보는 남김)', async () => {
  const refresh = F.refresh;
  const s = await ok('POST', '/api/ai/logout', {});
  assert.equal(s.connected, false);
  assert.deepEqual([F.revoked.token, F.revoked.token_type_hint, F.revoked.client_id], [refresh, 'refresh_token', 'issued-abc']);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'chatgpt.json'), 'utf8'));
  assert.ok(!saved.tokens && !saved.email);
  assert.equal(saved.clientId, 'issued-abc');
  assert.match(saved.hostId, /^urn:uuid:/);
  const ls = lines((await ask([{ role: 'user', text: 'hi' }])).text);
  assert.equal(ls.at(-1).code, 'login');
});

// ── 화면 쪽 (ai.js): ChatGPT 답을 그릴 때 HTML이 끼어들지 못하게 · 코드 블록만 꺼내기 · 문맥
const { md, extractCode, dayInstructions } = await import('../public/ai.js');
const { LANGS } = await import('../public/lang.js');

test('답 그리기: 마크다운 일부만, HTML은 글자로', () => {
  const h = md('## 제목\n**굵게** *기울임* `<b>코드</b>`\n- 하나\n- 둘\n\n| a | b |\n|---|---|\n| <i>x</i> | y |\n\n```\n<script>alert(1)</script>\n```\n<img src=x onerror=alert(1)>');
  assert.ok(!/<script|<img|<i>x/.test(h), h);
  assert.match(h, /<h4>제목<\/h4>/);
  assert.match(h, /<b>굵게<\/b> <i>기울임<\/i> <code>&lt;b&gt;코드&lt;\/b&gt;<\/code>/);
  assert.match(h, /<ul><li>하나<\/li><li>둘<\/li><\/ul>/);
  assert.match(h, /<td>&lt;i&gt;x&lt;\/i&gt;<\/td>/);
  assert.match(h, /<pre><code>&lt;script&gt;/);
  assert.match(h, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test('코드 꺼내기: 코드 블록만 (여러 개면 이어 붙임), 없으면 답 전체', () => {
  assert.equal(extractCode('설명\n```text\nsentence 1\nword a\n```\n끝'), 'sentence 1\nword a');
  assert.equal(extractCode('```\nsentence 1\n```\n그리고\n```\nsentence 2\n```'), 'sentence 1\n\nsentence 2');
  assert.equal(extractCode('sentence 1\nword a'), 'sentence 1\nword a');
});

test('문맥: 그날 문장·한국어 뜻·지금 표시', () => {
  const day = { date: '2026-12-01', pron: {}, sentences: [{ id: 1, hi: 'मुझे चाय पसंद है।', ko: '나는 차를 좋아해', words: [{ idx: 1, surface: 'चाय', gender: 'f', gloss: '차', note: '', tags: '', lemma: '' }], phrases: [], marks: [], links: [], note: '' }] };
  const t = dayInstructions(day, LANGS.hi);
  assert.match(t, /힌디어 선생님/);
  assert.match(t, /1\. मुझे चाय पसंद है।\n {3}한국어: 나는 차를 좋아해/);
  assert.match(t, /word चाय g=f gloss="차"/);
});

// ── 로그인 창: Chrome → Edge → 기본 브라우저 (진짜 브라우저는 안 띄움)
const { openLoginBrowser } = await import('../chatgpt.mjs');
// 경로는 / 로 쓰고 비교할 때 \ 로 맞춤 (윈도우 경로의 \ 가 글자로 헷갈리지 않게)
const win = (s) => s.replaceAll('/', path.win32.sep);
const winEnv = { ProgramFiles: win('C:/PF'), 'ProgramFiles(x86)': win('C:/PF86'), LOCALAPPDATA: win('C:/Users/me/AppData/Local') };
const tryOpen = (have, opts = {}) => {
  const runs = [];
  const name = openLoginBrowser('https://auth.openai.com/x?a=1&b=2', { platform: 'win32', env: winEnv, exists: (p) => have.some((h) => p.includes(win(h))), run: (exe, args) => runs.push([exe, args]), ...opts });
  return { name, runs };
};

test('로그인 창 브라우저: Chrome 먼저, 없으면 Edge, 그것도 없으면 기본 브라우저', () => {
  let r = tryOpen(['AppData/Local/Google/Chrome', 'Microsoft/Edge']); // 사용자 폴더에만 깔린 Chrome
  assert.equal(r.name, 'Chrome');
  assert.deepEqual(r.runs, [[win('C:/Users/me/AppData/Local/Google/Chrome/Application/chrome.exe'), ['https://auth.openai.com/x?a=1&b=2']]]);
  r = tryOpen(['Microsoft/Edge']);
  assert.equal(r.name, 'Edge');
  assert.match(r.runs[0][0], /msedge\.exe$/);
  r = tryOpen([]);
  assert.deepEqual([r.name, r.runs[0][0]], ['기본 브라우저', 'explorer.exe']);
  // 윈도우가 아니거나 이상한 주소면 열지 않음 (화면이 앱 창에서 엶)
  assert.equal(tryOpen(['Google/Chrome'], { platform: 'darwin' }).name, null);
  const bad = [];
  assert.equal(openLoginBrowser('file:///C:/x', { platform: 'win32', env: winEnv, exists: () => true, run: (...a) => bad.push(a) }), null);
  assert.equal(bad.length, 0);
});

test('로그인 시작: 화면이 열어 달라고 할 때만 브라우저를 엶', async () => {
  const r = await ok('POST', '/api/ai/login', {});
  assert.equal(r.opened, null);
});

// ── 문장 만들기: ChatGPT가 문장 블록으로 주면 카드 + "문장에 넣기"
const { fences, sentencePairs, fixNo, isMarkCode } = await import('../public/ai.js');
const ANS = '옮겨 봤어요.\n\n```sentences\n나는 아침 차를 좋아한다\nमुझे सुबह की चाय पसंद है।\n\n2. 그는 어제 시장에 갔다\n- वह कल बाज़ार गया।\n```\n\n오늘 문장에 넣을까요?\n\n```\nsentence 1\n```';

test('문장 블록: 순서대로 찾고, 번호·글머리를 떼고 한국어/외국어 짝짓기', () => {
  const fs_ = fences(ANS);
  assert.deepEqual(fs_.map((f) => f.lang), ['sentences', '']);
  assert.deepEqual(sentencePairs(fs_[0].lines), [
    { ko: '나는 아침 차를 좋아한다', hi: 'मुझे सुबह की चाय पसंद है।' },
    { ko: '그는 어제 시장에 갔다', hi: 'वह कल बाज़ार गया।' },
  ]);
  assert.equal(fences('```sentences\n가\nनमस्ते')[0].lines.length, 2); // 답을 받는 중(닫히지 않음)
  assert.equal(extractCode(ANS), 'sentence 1'); // 표시 코드에는 문장 블록이 섞이지 않음
});

test('답 그리기: 문장 블록만 카드로, 나머지 코드는 그대로 (몇 번째 블록인지 함께)', () => {
  const seen = [];
  const h = md(ANS, { block: (lang, lines, n) => { seen.push([lang, n]); return lang === 'sentences' ? `<div class="card">${lines.length}</div>` : null; } });
  assert.deepEqual(seen, [['sentences', 0], ['', 1]]);
  assert.match(h, /<div class="card">5<\/div>/);
  assert.match(h, /<pre><code>sentence 1<\/code><\/pre>/);
  assert.match(md(ANS), /<pre><code>나는 아침/); // 카드 없이 그리면 보통 코드
});

test('문맥: 문장이 없는 날은 문장 만들기부터 · 문장 블록 형식 안내', () => {
  const empty = dayInstructions({ date: '2026-12-01', pron: {}, sentences: [] }, LANGS.hi);
  assert.match(empty, /```sentences\n한국어 문장\n힌디어 문장/);
  assert.match(empty, /오늘은 아직 문장이 없어/);
  assert.match(empty, /오늘 문장에 넣을까요\?/);
  const one = dayInstructions({ date: '2026-12-01', pron: {}, sentences: [{ id: 1, hi: 'नमस्ते', ko: '안녕', words: [], phrases: [], marks: [], links: [], note: '' }] }, LANGS.es);
  assert.match(one, /오늘 문장은 1개야/);
  assert.match(one, /스페인어 문장/);
  assert.match(one, /```fix-1\n한국어 문장\n스페인어 문장/); // 문장이 있으면 고치기 블록 안내
  assert.doesNotMatch(empty, /fix-/);
  // 대화에서도 표시 코드를 쓸 수 있게: 블록 형식·문법·단어 번호
  assert.match(one, /```dhcode\nsentence 1/);
  assert.match(one, /## 문법/);
  assert.match(one, /단어 번호: नमस्ते@1/);
  assert.doesNotMatch(empty, /dhcode/);
});

test('표시 코드 블록: dhcode 이거나 이름 없이 sentence N 으로 시작하면 카드, 표시 코드 채우기에도 쓰임', () => {
  assert.equal(isMarkCode('dhcode', ['word x']), true);
  assert.equal(isMarkCode('', ['# 1번', 'sentence 1', 'word x gloss="y"']), true);
  assert.equal(isMarkCode('', ['तमिल और हिंदी सीखने के साथ-साथ']), false);
  assert.equal(isMarkCode('python', ['sentence 1']), false);
  const ans = '표시했어요.\n\n```dhcode\nsentence 1\nphrase "के साथ-साथ" gloss="~하면서"\n```';
  const seen = [];
  md(ans, { block: (lang, lines, n) => { seen.push([lang, n, isMarkCode(lang, lines)]); return null; } });
  assert.deepEqual(seen, [['dhcode', 0, true]]);
  assert.equal(extractCode(ans), 'sentence 1\nphrase "के साथ-साथ" gloss="~하면서"');
});

// ── 문장 고치기: ChatGPT가 fix-N 블록으로 주면 카드 + "N번 문장 고치기"
test('고치기 블록: 번호를 읽고, 표시 코드에는 섞이지 않음', () => {
  const ans = '봉사라는 말을 넣었어요.\n\n```fix-2\n마침 KOICA 봉사단원 모집 공고가 떴다\nतभी KOICA ने स्वयंसेवकों की भर्ती का विज्ञापन जारी किया।\n```\n\n```\nsentence 2\n```';
  const fs_ = fences(ans);
  assert.deepEqual(fs_.map((f) => f.lang), ['fix-2', '']);
  assert.equal(fixNo(fs_[0].lang), 2);
  assert.equal(fixNo('sentences'), 0);
  assert.equal(fixNo('fix-'), 0);
  assert.deepEqual(sentencePairs(fs_[0].lines), [{ ko: '마침 KOICA 봉사단원 모집 공고가 떴다', hi: 'तभी KOICA ने स्वयंसेवकों की भर्ती का विज्ञापन जारी किया।' }]);
  assert.equal(extractCode(ans), 'sentence 2');
  const seen = [];
  md(ans, { block: (lang, lines, n) => { seen.push([lang, n]); return null; } });
  assert.deepEqual(seen, [['fix-2', 0], ['', 1]]);
});

test('대화 저장: 날짜마다 여러 개 · 고치기 · 지우기 · 잘못된 메시지는 거절', async () => {
  const j = (method, url, body) => fetch(B + url, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  await j('POST', '/api/lang', { lang: 'hi' }); // 처음 켠 앱: 언어부터
  const msgs = [{ role: 'user', text: '질문', sel: '선택한 문장: 1번 문장' }, { role: 'assistant', text: '답', stopped: true, added: [0, 0, -1, 'x'] }];
  const a = await (await j('POST', '/api/day/2026-01-02/chats', { title: '첫 대화', msgs })).json();
  const b = await (await j('POST', '/api/day/2026-01-02/chats', { title: '둘째', msgs: [msgs[0]] })).json();
  assert.ok(a.id && b.id && a.id !== b.id);
  assert.deepEqual(a.msgs[1], { role: 'assistant', text: '답', stopped: true, added: [0] });
  const up = await (await j('PUT', `/api/chats/${a.id}`, { title: '첫 대화', msgs: [...msgs, { role: 'user', text: '또' }], revision: a.revision })).json();
  assert.equal(up.msgs.length, 3);
  assert.notEqual(up.revision, a.revision);
  assert.equal((await j('PUT', `/api/chats/${a.id}`, { title: '다른 창', msgs, revision: a.revision })).status, 409);
  let list = (await (await j('GET', '/api/day/2026-01-02/chats')).json()).chats;
  assert.deepEqual(list.map((c) => c.id), [b.id, a.id]); // 새것부터
  assert.deepEqual(list[1].msgs, up.msgs);
  assert.equal((await (await j('GET', '/api/day/2026-01-03/chats')).json()).chats.length, 0);
  assert.equal((await j('POST', '/api/day/2026-01-02/chats', { msgs: [{ role: 'error', text: 'x' }] })).status, 400);
  assert.equal((await j('PUT', '/api/chats/999999', { msgs: [] })).status, 404);
  await j('DELETE', `/api/chats/${b.id}`);
  list = (await (await j('GET', '/api/day/2026-01-02/chats')).json()).chats;
  assert.deepEqual(list.map((c) => c.id), [a.id]);
});

test('답 그리기: 링크·인용·들여쓴 목록', async () => {
  const { md } = await import('../public/ai.js');
  const h = md('[문서](https://example.com/a?b=1&c=2) 그리고 https://x.org/p. 끝\n> 인용 **굵게**\n\n1. 하나\n   - 안쪽\n   - 안쪽2\n2. 둘\n\n[나쁜](javascript:alert(1))');
  assert.match(h, /<a href="https:\/\/example\.com\/a\?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">문서<\/a>/);
  assert.match(h, /<a href="https:\/\/x\.org\/p"[^>]*>https:\/\/x\.org\/p<\/a>\. 끝/);
  assert.match(h, /<blockquote>인용 <b>굵게<\/b><\/blockquote>/);
  assert.match(h, /<ol><li>하나<ul><li>안쪽<\/li><li>안쪽2<\/li><\/ul><\/li><li>둘<\/li><\/ol>/);
  assert.ok(!/href="javascript/.test(h), h);
});

test('메모로 옮기기·복사: 메모 서식으로, 문장·고치기·표시 코드 블록은 메모에서 뺌', async () => {
  const { mdToMemo, mdPlain } = await import('../public/ai.js');
  const src = '## 핵심\n* 첫째 `코드`\n  * 안쪽\n1) 번호\n> 인용\n\n| 단어 | 뜻 |\n|---|---|\n| a | 가 |\n\n```sentences\n한국어\n외국어\n```\n```dhcode\nsentence 1\n```\n```\n보통 코드\n```\n[링크](https://e.com)';
  assert.equal(mdToMemo(src), '**핵심**\n- 첫째 코드\n- 안쪽\n1) 번호\n인용\n\n단어 · 뜻\na · 가\n\n보통 코드\n링크 (https://e.com)');
  assert.match(mdPlain(src), /^핵심\n/);
  assert.match(mdPlain(src), /한국어\n외국어\nsentence 1\n보통 코드/);
});

test('뜻·태그·메모 쓰는 법: 대화 문맥과 표시 코드 요청문에 모두 들어감 (모든 사용자 공통)', async () => {
  const { dayInstructions } = await import('../public/ai.js');
  const { promptFor, WRITE_RULES } = await import('../public/dhcode.js');
  const { LANGS } = await import('../public/lang.js');
  const L = Object.values(LANGS)[0];
  const sentences = [{ id: 1, hi: 'a b', ko: '가', words: [], phrases: [], links: [], marks: [], breaks: [], note: '' }];
  assert.match(WRITE_RULES, /태그는 남발하지 마/);
  assert.match(WRITE_RULES, /메모\(note\)에/);
  for (const day of [{ date: '2026-12-03', sentences: [] }, { date: '2026-12-03', sentences }]) assert.ok(dayInstructions(day, L).includes(WRITE_RULES));
  assert.ok(promptFor(sentences, null, {}, L).includes(WRITE_RULES));
  // 같은 단어는 같은 뜻으로: 단어장에 이미 있는 뜻을 대화 문맥·요청문에 함께
  assert.match(WRITE_RULES, /같은 단어는 같은 뜻으로/);
  const known = { a: ['~도', '~조차'] };
  assert.match(promptFor(sentences, null, {}, L, known), /단어장에 이미 있는 뜻[^\n]*\na: ~도 \/ ~조차/);
  assert.match(dayInstructions({ date: '2026-12-03', sentences, known }, L), /a: ~도 \/ ~조차/);
  assert.doesNotMatch(promptFor(sentences, null, {}, L, {}), /## 단어장에 이미 있는 뜻/);
});

test('질문 남용 막기: 1분에 너무 많이 보내면 429 (요금제 사용량 보호)', async () => {
  const st = [];
  for (let i = 0; i < 25 && !st.includes(429); i++) st.push((await ask([{ role: 'user', text: `q${i}` }])).status);
  assert.ok(st.includes(429), JSON.stringify(st));
  assert.match((await ask([{ role: 'user', text: 'x' }])).text, /너무 잦아요/);
});
