// ChatGPT 연결 (OpenAI 'Sign in with ChatGPT') — 사용자의 ChatGPT 요금제 사용량으로 답을 받음. API 키 없음
// - 로그인: OAuth + PKCE. 돌아오는 주소는 http://127.0.0.1:포트/auth/callback (OpenAI 규칙: localhost 말고 127.0.0.1, 경로 고정)
// - 처음 로그인하면 OpenAI가 이 설치본의 client_id를 발급 → 저장해 두고 다음부터 씀
// - 토큰은 이 컴퓨터 data/chatgpt.json 에만, 금고(secret.mjs)로 암호화해서. 기기 연동 폴더·백업·화면으로 보내지 않음
// - 질문은 서버가 대신 보냄 (화면 코드에는 토큰이 없음). 답은 조각조각(스트리밍) 화면으로 넘김
// 테스트는 DAILYHINDI_AI_ISSUER / DAILYHINDI_AI_API 로 가짜 OpenAI 서버를 씀
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID, createHash } from 'node:crypto';

const ISSUER = (process.env.DAILYHINDI_AI_ISSUER || 'https://auth.openai.com').replace(/\/$/, '');
const API = (process.env.DAILYHINDI_AI_API || 'https://api.openai.com/v1').replace(/\/$/, '');
const RESOURCE = 'https://api.openai.com/v1';
const SCOPE = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const DYNAMIC = 'dynamic_agent_client'; // 첫 로그인 때만 (발급받은 client_id는 저장)
export const CALLBACK_PATH = '/auth/callback';
export const USAGE_URL = 'https://chatgpt.com/settings/usage';
// 새로 받기 전에 다시 로그인해야 하는 경우 (이 오류면 토큰을 지우고 로그인 화면으로)
const REFRESH_DEAD = new Set(['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused']);

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const rand = (n = 32) => b64url(randomBytes(n));

/** 화면에 보여 줄 오류. code: login(다시 로그인) · limit(사용 한도) · busy(잠시 뒤) · eligible(요금제) · other */
export class AiError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}
const notConnected = () => new AiError('login', 'ChatGPT에 로그인해 주세요.', 401);
const netErr = () => new AiError('busy', 'ChatGPT에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.', 503);

/** OpenAI 오류 → 한국어 안내 */
function mapError(status, j) {
  const err = j?.error || j?.response?.error || {};
  const code = err.code || j?.code || '';
  const detail = String(j?.detail || err.message || '').slice(0, 300);
  if (code === 'subscription_sharing_usage_limit_exceeded' || status === 429)
    return new AiError('limit', 'ChatGPT 요금제 사용 한도에 도달했어요. 한도가 풀리면 다시 쓸 수 있어요.', 429);
  if (code === 'subscription_sharing_user_not_eligible')
    return new AiError('eligible', '이 ChatGPT 계정은 다른 앱에서 요금제를 쓸 수 없어요. Plus 또는 Pro 요금제가 필요해요.', 403);
  if (code === 'subscription_sharing_invalid_user' || status === 401)
    return new AiError('login', 'ChatGPT 연결이 끊겼어요. 다시 로그인해 주세요.', 401);
  if (code === 'subscription_sharing_unsupported_capability')
    return new AiError('other', `ChatGPT 요금제로는 이 요청을 보낼 수 없어요${err.param ? ` (${err.param})` : ''}.`, 400);
  if (code.endsWith('_unavailable') || status === 503 || status >= 500)
    return new AiError('busy', 'ChatGPT가 지금 응답하지 않아요. 잠시 뒤 다시 해 주세요.', 503);
  if (status === 403 || code === 'subscription_sharing_route_not_supported')
    return new AiError('other', `지금 이 계정이나 지역에서는 쓸 수 없어요.${detail ? ` (${detail})` : ''}`, 403);
  return new AiError('other', `ChatGPT 요청이 실패했어요.${detail ? ` (${detail})` : ''}`, status || 400);
}

// ── 로그인 화면 열기: 앱 창이 아니라 평소 쓰는 브라우저 창에서 (ChatGPT에 이미 로그인돼 있을 가능성이 큼)
// Chrome → Edge → 윈도우 기본 브라우저. 돌아오는 주소는 이 서버라 어느 브라우저든 상관없음
// Windows 경로라 path.win32 (다른 OS에서 테스트해도 \ 와 / 가 섞이지 않게)
export function browserCandidates(env = process.env) {
  const pf = env.ProgramFiles, pf86 = env['ProgramFiles(x86)'], local = env.LOCALAPPDATA;
  return [
    ...[pf, pf86, local].filter(Boolean).map((b) => ({ name: 'Chrome', exe: path.win32.join(b, 'Google', 'Chrome', 'Application', 'chrome.exe') })),
    ...[pf86, pf].filter(Boolean).map((b) => ({ name: 'Edge', exe: path.win32.join(b, 'Microsoft', 'Edge', 'Application', 'msedge.exe') })),
  ];
}
const runDetached = (exe, args) => spawn(exe, args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
/** 연 브라우저 이름. 이 컴퓨터에서 못 열면 null (화면이 앱 창에서 엶) */
export function openLoginBrowser(url, { platform = process.platform, env = process.env, exists = fs.existsSync, run = runDetached } = {}) {
  if (platform !== 'win32' || !/^https?:\/\//.test(url)) return null;
  const b = browserCandidates(env).find((x) => exists(x.exe));
  if (b) { run(b.exe, [url]); return b.name; }
  run('explorer.exe', [url]);
  return '기본 브라우저';
}

/** id_token 안의 이름·이메일 (토큰 주소에서 직접 받은 것이라 표시용으로만 읽음) */
function idClaims(idToken) {
  try { return JSON.parse(Buffer.from(String(idToken).split('.')[1], 'base64url').toString('utf8')) || {}; } catch { return {}; }
}

export function createChatGPT({ dir, appName, vault, log = () => {} }) {
  const FILE = path.join(dir, 'chatgpt.json');
  const read = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')) || {}; } catch { return {}; } };
  const S = read();
  // 설치본 표시: 처음 한 번 만들고 계속 씀 (이메일 같은 개인 정보가 아닌 임의 값)
  if (!/^urn:uuid:[0-9a-f-]{36}$/.test(S.hostId || '')) S.hostId = `urn:uuid:${randomUUID()}`;
  const save = () => {
    const tmp = `${FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(S, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, FILE); // 한 번에 바꿔치기 (쓰다 꺼져도 반쯤 쓴 파일이 남지 않게)
  };
  save();

  // 토큰: 파일에는 S.tokens(암호화된 모양), 쓰는 값은 T. 처음 쓸 때 한 번 풂 (예전 평문이면 암호화해서 다시 저장)
  let T = null, tokP = null;
  const sealSave = async () => {
    const cur = T, sealed = await vault.seal(cur);
    if (T !== cur) return; // 그 사이에 바뀜(로그아웃 등) → 그쪽이 저장함
    if (cur) S.tokens = sealed; else delete S.tokens;
    save();
  };
  // 금고가 잠깐 못 풀면(busy) 토큰을 지우지 않고 오류만 → 다음에 다시 풂
  const tokens = async () => {
    await (tokP ||= (async () => {
      const t = await vault.open(S.tokens);
      if (S.tokens && !t) { log('ChatGPT 토큰을 풀지 못해 연결을 끊음'); forget(); return; }
      T = t;
      if (T && !vault.isSealed(S.tokens)) await sealSave();
    })().catch((e) => { tokP = null; throw new AiError('busy', e.busy ? e.message : '저장된 로그인 정보를 읽지 못했어요. 잠시 뒤 다시 해 주세요.', 503); }));
    return T;
  };
  if (S.tokens) tokens().catch((e) => log('ChatGPT 토큰 읽기 실패', e.message)); // 서버가 켜질 때 미리 (첫 질문이 기다리지 않게)

  let disco = null;
  async function discovery() {
    if (disco) return disco;
    let j;
    try {
      const r = await fetch(`${ISSUER}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(String(r.status));
      j = await r.json();
    } catch { throw netErr(); }
    if (String(j.issuer).replace(/\/$/, '') !== ISSUER || !j.authorization_endpoint || !j.token_endpoint) throw new AiError('other', 'ChatGPT 로그인 정보를 확인하지 못했어요.', 502);
    return (disco = j);
  }

  async function tokenRequest(params) {
    const d = await discovery();
    let r;
    try {
      r = await fetch(d.token_endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: new URLSearchParams(params), signal: AbortSignal.timeout(20000),
      });
    } catch { throw netErr(); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) {
      const e = new AiError('other', 'ChatGPT 로그인을 마치지 못했어요.', 400);
      e.oauth = j.error || '';
      e.httpStatus = r.status;
      throw e;
    }
    return j;
  }

  const keep = (j) => {
    T = {
      access: j.access_token,
      refresh: j.refresh_token || T?.refresh || null,
      id: j.id_token || T?.id || null,
      scope: j.scope || T?.scope || SCOPE,
      expiresAt: Date.now() + (Number(j.expires_in) || 3600) * 1000,
    };
  };
  let gen = 0; // 로그아웃·새 로그인마다 +1
  const forget = () => { gen++; T = null; delete S.tokens; delete S.name; delete S.email; delete S.sub; save(); };

  // ── 로그인 시작 / 돌아옴
  const pending = new Map(); // state → { verifier, nonce, redirect, clientId, at }
  /** open: 이 컴퓨터의 브라우저로 로그인 화면을 엶 (화면에서 누른 경우). 테스트는 열지 않음 */
  async function loginStart(port, { open = false } = {}) {
    const d = await discovery();
    for (const [k, v] of pending) if (Date.now() - v.at > 15 * 60 * 1000) pending.delete(k);
    while (pending.size >= 5) pending.delete(pending.keys().next().value);
    const verifier = rand(48), state = rand(24), nonce = rand(24);
    const redirect = `http://127.0.0.1:${port}${CALLBACK_PATH}`;
    const q = new URLSearchParams({
      response_type: 'code',
      client_id: S.clientId || DYNAMIC,
      redirect_uri: redirect,
      scope: SCOPE,
      resource: RESOURCE,
      state, nonce,
      code_challenge: b64url(createHash('sha256').update(verifier).digest()),
      code_challenge_method: 'S256',
      ext_agent_host_id: S.hostId,
    });
    if (!S.clientId) q.set('agent_name_hint', appName);
    pending.set(state, { verifier, nonce, redirect, clientId: S.clientId || null, at: Date.now() });
    const url = `${d.authorization_endpoint}?${q}`;
    let opened = null;
    if (open) { try { opened = openLoginBrowser(url); } catch (e) { log('로그인 브라우저 열기 실패', e.message); } }
    return { url, opened };
  }

  /** /auth/callback?code=…&state=…(&client_id=…) → { ok, message } */
  async function callback(sp) {
    const p = pending.get(sp.get('state') || '');
    if (!p) return { ok: false, message: '로그인 요청을 찾을 수 없어요. 앱에서 다시 시작해 주세요.' };
    pending.delete(sp.get('state'));
    if (sp.get('error')) return { ok: false, message: sp.get('error') === 'access_denied' ? '로그인을 취소했어요.' : `로그인하지 못했어요 (${String(sp.get('error')).slice(0, 80)}).` };
    const code = sp.get('code');
    const clientId = sp.get('client_id') || p.clientId;
    if (!code) return { ok: false, message: '로그인 결과가 비어 있어요. 다시 해 주세요.' };
    if (!clientId || clientId === DYNAMIC || !/^[A-Za-z0-9_-]{1,200}$/.test(clientId)) return { ok: false, message: '이 앱의 등록 정보를 받지 못했어요. 다시 해 주세요.' };
    let j;
    try {
      j = await tokenRequest({ grant_type: 'authorization_code', client_id: clientId, code, code_verifier: p.verifier, redirect_uri: p.redirect, resource: RESOURCE });
    } catch (e) {
      log('ChatGPT 로그인 실패', e.oauth || e.message);
      return { ok: false, message: e.message };
    }
    const c = idClaims(j.id_token);
    if (j.id_token && c.nonce && c.nonce !== p.nonce) return { ok: false, message: '로그인 확인값이 맞지 않아요. 다시 해 주세요.' };
    await tokens().catch(() => {}); // 예전 토큰 읽기가 끝난 뒤에 새 토큰으로 (나중에 덮이지 않게)
    gen++; // 그 사이 새로 받던 예전 토큰은 버림
    S.clientId = clientId;
    keep(j);
    S.sub = c.sub || null;
    S.name = c.name || null;
    S.email = c.email || null;
    try { await sealSave(); } catch (e) { return { ok: false, message: e.message }; }
    log('ChatGPT 연결');
    return { ok: true, message: 'ChatGPT와 연결됐어요.' };
  }

  // ── 토큰 (만료 2분 전이면 새로 받음, 동시에 여러 번 받지 않게 하나로 묶음)
  // 새로 받는 도중 로그아웃(또는 다시 로그인)하면 gen이 바뀜 → 늦게 도착한 토큰은 버림 (로그인 상태로 되살아나지 않게)
  let refreshing = null;
  async function refresh() {
    const t = await tokens();
    if (!t?.refresh || !S.clientId) { forget(); throw notConnected(); }
    const g = gen;
    try {
      const j = await tokenRequest({ grant_type: 'refresh_token', client_id: S.clientId, refresh_token: t.refresh, resource: RESOURCE });
      if (g !== gen) throw notConnected();
      keep(j);
      await sealSave();
    } catch (e) {
      if (g !== gen) throw notConnected();
      if (REFRESH_DEAD.has(e.oauth) || e.httpStatus === 401) {
        log('ChatGPT 토큰 만료 — 다시 로그인 필요', e.oauth || e.httpStatus);
        forget();
        throw new AiError('login', 'ChatGPT 연결이 끊겼어요. 다시 로그인해 주세요.', 401);
      }
      throw e.code === 'busy' ? e : new AiError('busy', 'ChatGPT 연결을 새로 고치지 못했어요. 잠시 뒤 다시 해 주세요.', 503);
    }
  }
  async function accessToken(force = false) {
    const t = await tokens();
    if (!t?.access) throw notConnected();
    if (force || t.expiresAt - Date.now() < 2 * 60 * 1000) {
      refreshing ||= refresh().finally(() => { refreshing = null; });
      await refreshing;
    }
    return T.access;
  }

  /** OpenAI API 호출. 401이면 토큰을 한 번 새로 받아 다시 */
  async function apiFetch(pathname, init = {}, signal) {
    for (let tryNo = 0; ; tryNo++) {
      const token = await accessToken(tryNo > 0);
      let r;
      try {
        r = await fetch(API + pathname, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` }, signal });
      } catch (e) {
        if (signal?.aborted) throw e;
        throw netErr();
      }
      if (r.status === 401 && tryNo === 0) { await r.body?.cancel().catch(() => {}); continue; }
      if (!r.ok) throw mapError(r.status, await r.json().catch(() => ({})));
      return r;
    }
  }

  // ── 모델 목록 (계정마다 다름, 서버가 준 순서 그대로). efforts: 그 모델이 받는 생각 깊이 단계 (없으면 고를 수 없음)
  let modelCache = null;
  async function models() {
    if (modelCache && Date.now() - modelCache.at < 10 * 60 * 1000) return modelCache.list;
    const r = await apiFetch('/models', { headers: { accept: 'application/json' } }, AbortSignal.timeout(20000));
    const j = await r.json().catch(() => ({}));
    const list = (j.models || j.data || [])
      .filter((m) => (m.visibility ?? 'list') === 'list')
      .map((m) => ({ id: String(m.slug || m.id || ''), name: String(m.display_name || m.slug || m.id || ''), ...effortsOf(m) }))
      .filter((m) => m.id);
    modelCache = { at: Date.now(), list };
    return list;
  }
  async function pickModel() {
    const list = await models();
    if (!list.length) throw new AiError('eligible', '이 ChatGPT 계정으로 쓸 수 있는 모델이 없어요.', 403);
    return list.some((m) => m.id === S.model) ? S.model : list[0].id;
  }

  // ── 질문 → 답 (조각마다 onDelta). input: [{ role: 'user'|'assistant', text }]
  async function chat({ instructions, input }, onDelta, signal) {
    const model = await pickModel();
    const body = {
      model,
      instructions,
      input: input.map((m) => ({ role: m.role, content: m.text })),
      store: false, // 요금제 사용: 대화를 OpenAI에 저장하지 않고 매번 전체를 보냄
      stream: true,
    };
    // 생각 깊이: 고른 게 있고 그 모델이 받는 단계일 때만 (아니면 모델 기본값)
    const info = (await models()).find((m) => m.id === model);
    if (S.effort && info?.efforts.includes(S.effort)) body.reasoning = { effort: S.effort };
    const sig = AbortSignal.any([signal, AbortSignal.timeout(5 * 60 * 1000)].filter(Boolean));
    const r = await apiFetch('/responses', {
      method: 'POST', headers: { 'content-type': 'application/json', accept: 'text/event-stream' }, body: JSON.stringify(body),
    }, sig);
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '', done = false, text = '';
    const handle = (raw) => {
      const data = raw.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n');
      if (!data || data === '[DONE]') return;
      let ev;
      try { ev = JSON.parse(data); } catch { return; }
      if (ev.type === 'response.output_text.delta' && typeof ev.delta === 'string') { text += ev.delta; onDelta(ev.delta); }
      else if (ev.type === 'response.completed') done = true;
      else if (ev.type === 'response.failed' || ev.type === 'error') throw mapError(0, ev.type === 'error' ? { error: ev.error || ev } : ev);
      else if (ev.type === 'response.incomplete') throw new AiError('other', `답이 끝까지 오지 않았어요${ev.response?.incomplete_details?.reason ? ` (${ev.response.incomplete_details.reason})` : ''}.`, 502);
    };
    try {
      for (;;) {
        const { value, done: end } = await reader.read();
        if (end) break;
        buf += dec.decode(value, { stream: true });
        let k;
        while ((k = buf.search(/\r?\n\r?\n/)) >= 0) {
          const raw = buf.slice(0, k);
          buf = buf.slice(k).replace(/^\r?\n\r?\n/, '');
          handle(raw);
        }
      }
      if (buf.trim()) handle(buf);
    } catch (e) {
      if (e instanceof AiError || signal?.aborted) throw e;
      throw new AiError('busy', '답을 받는 중에 연결이 끊겼어요. 다시 해 주세요.', 502);
    } finally { reader.cancel().catch(() => {}); }
    if (!done) throw new AiError('busy', '답이 중간에 끊겼어요. 다시 해 주세요.', 502);
    return { model, text };
  }

  async function logout() {
    const refreshToken = (await tokens().catch(() => null))?.refresh;
    if (refreshToken && S.clientId) {
      try {
        const d = await discovery();
        if (d.revocation_endpoint) {
          await fetch(d.revocation_endpoint, {
            method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ token: refreshToken, token_type_hint: 'refresh_token', client_id: S.clientId }),
            signal: AbortSignal.timeout(8000),
          });
        }
      } catch (e) { log('ChatGPT 로그아웃 알림 실패', e.message); }
    }
    modelCache = null;
    forget();
    log('ChatGPT 연결 끊음');
    return status();
  }

  function status() {
    return { connected: !!S.tokens, name: S.name || null, email: S.email || null, model: S.model || null, effort: S.effort || '', welcomed: !!S.welcomed, usageUrl: USAGE_URL };
  }
  function setModel(id) {
    if (typeof id !== 'string' || !/^[\w.:-]{1,100}$/.test(id)) throw new AiError('other', '모델 이름을 확인해 주세요.', 400);
    S.model = id;
    save();
    return status();
  }
  /** 생각 깊이. '' 이면 모델 기본값 */
  function setEffort(e) {
    if (typeof e !== 'string' || !/^([a-z]{1,20})?$/.test(e)) throw new AiError('other', '생각 깊이를 확인해 주세요.', 400);
    if (e) S.effort = e; else delete S.effort;
    save();
    return status();
  }
  function welcomed() { S.welcomed = true; save(); return status(); }

  return { status, loginStart, callback, logout, models, setModel, setEffort, welcomed, chat, pickModel };
}

/** 모델 정보 → { efforts: ['low', …], defaultEffort } (목록 형식이 조금 달라도 읽음) */
export function effortsOf(m) {
  const raw = m.supported_reasoning_levels ?? m.supported_reasoning_efforts ?? m.reasoning_efforts ?? m.reasoning?.supported_efforts ?? [];
  const efforts = [...new Set((Array.isArray(raw) ? raw : [])
    .map((x) => String(typeof x === 'string' ? x : x?.effort || x?.id || ''))
    .filter((x) => /^[a-z]{1,20}$/.test(x)))];
  const d = m.default_reasoning_level ?? m.default_reasoning_effort ?? m.reasoning?.default_effort;
  const def = String(typeof d === 'string' ? d : d?.effort || '');
  return { efforts, defaultEffort: efforts.includes(def) ? def : null };
}
