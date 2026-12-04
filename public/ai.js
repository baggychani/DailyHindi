// ChatGPT 연결 — 화면 쪽: 설정의 연결 카드 · 날짜 화면 옆 질문 패널 · 표시 코드 채우기
// 로그인 토큰은 서버(chatgpt.mjs)에만 있음. 화면은 문맥(그날 문장·지금 표시)과 대화만 만들어 보냄
// 대화는 날짜마다 이 브라우저(localStorage)에 보관
import { esc, wordsOf, fmtDate, parsePaste, todayStr } from './shared.js';
import { toCode, promptFor, specFor, WRITE_RULES, knownList } from './dhcode.js';
import { debounce, ask } from './dom.js';

let C; // { L, api, toast, getDay, openCode }
export const ai = { connected: false, name: null, email: null, model: null, welcomed: false, usageUrl: 'https://chatgpt.com/settings/usage' };
const listeners = new Set();
const changed = () => listeners.forEach((f) => f());

export const AI_ICON = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6.5 1.8l1.1 3.1 3.1 1.1-3.1 1.1-1.1 3.1-1.1-3.1-3.1-1.1 3.1-1.1zM12 9.2l.6 1.7 1.7.6-1.7.6-.6 1.7-.6-1.7-1.7-.6 1.7-.6z" fill="currentColor"/></svg>`;

export async function loadAI() {
  try {
    const r = await fetch('/api/ai');
    if (r.ok) Object.assign(ai, await r.json());
  } catch {}
  if (C?.labMode) {
    const mode = C.labMode();
    P.busy?.abort();
    Object.assign(ai, { connected: mode.startsWith('ai-') || mode === 'offline', welcomed: true });
  }
  changed();
  if (ai.connected && !ai.welcomed) showWelcome();
  return ai;
}

// ── 로그인 (OpenAI 화면은 새 창에서. 돌아오면 그 창이 알려 줌 + 앱 창으로 돌아올 때 다시 확인)
// 서버가 Chrome(없으면 Edge·기본 브라우저)으로 로그인 화면을 엶. 다른 브라우저라 알림이 안 오니 끝날 때까지 상태를 살핌
// 서버가 못 열면 이 앱 창에서 새 창으로 (그것도 막히면 이 창에서 다녀옴)
let loggingIn = false, loginWatch = 0;
async function startLogin() {
  let r;
  try { r = await C.api('POST', '/api/ai/login', { open: true }); } catch { return; }
  loggingIn = true;
  watchLogin();
  if (r.opened) { C.toast(`${esc(r.opened)}에서 ChatGPT 로그인 창을 열었어요. 로그인하고 허용하면 여기로 이어져요.`, 6000); return; }
  const w = window.open(r.url, '_blank');
  if (w) { try { w.opener = null; } catch {} return; }
  try { sessionStorage.setItem('dh-ai-inplace', '1'); } catch {} // 돌아오는 페이지가 이 표시를 보고 앱으로 되돌림
  location.assign(r.url);
}
function watchLogin() {
  clearInterval(loginWatch);
  const end = Date.now() + 10 * 60 * 1000;
  loginWatch = setInterval(async () => {
    if (Date.now() > end) { loggingIn = false; return clearInterval(loginWatch); }
    try {
      const s = await (await fetch('/api/ai')).json();
      if (s.connected) { clearInterval(loginWatch); loggingIn = false; loadAI(); }
    } catch {}
  }, 2000);
}

async function logout() {
  if (!(await ask('ChatGPT 연결을 끊을까요?', { sub: '다시 쓰려면 로그인해야 해요.', ok: '연결 끊기' }))) return;
  try { Object.assign(ai, await C.api('POST', '/api/ai/logout', {})); } catch {}
  changed();
}

// OpenAI 안내: 처음 로그인했을 때 한 번만
function showWelcome() {
  if (document.querySelector('.overlay.ai-welcome')) return;
  const wrap = document.createElement('div');
  wrap.className = 'overlay ai-welcome';
  wrap.innerHTML = `<div class="modal rs">
    <h2>ChatGPT 요금제로 쓰고 있어요</h2>
    <p class="ai-wsub">이 앱에서 ChatGPT에 묻는 질문은 내 ChatGPT 요금제 사용량으로 처리돼요. 다른 앱과 사용 한도를 같이 써요.</p>
    <div class="ai-wfoot"><a href="${esc(ai.usageUrl)}" target="_blank" rel="noopener">사용량 관리</a><span class="sp"></span><button class="btn primary" data-ok>확인</button></div>
  </div>`;
  document.body.appendChild(wrap);
  wrap.querySelector('[data-ok]').addEventListener('click', async () => {
    wrap.remove();
    try { Object.assign(ai, await C.api('POST', '/api/ai/welcomed', {})); } catch {}
  });
}

// ── 질문 보내기: 답이 오는 대로 onText(지금까지 받은 글자 전체)
export class AskError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
export async function streamChat(body, onText, signal) {
  if (C?.labMode) {
    const mode = C.labMode();
    if (mode === 'offline') throw new AskError('busy', '인터넷 연결이 끊겼어요. 연결 후 다시 시도하세요.');
    if (mode === 'ai-limit') throw new AskError('limit', '모의 사용량 한도에 도달했어요. 잠시 후 다시 시도하세요.');
    if (mode !== 'ai-slow' && mode !== 'ai-ok') throw new AskError('other', '개발실에서는 실제 AI에 연결하지 않아요.');
    await new Promise((resolve, reject) => {
      const cancel = () => { clearTimeout(timer); reject(new AskError('abort', '멈췄어요.')); };
      const timer = setTimeout(() => { signal?.removeEventListener('abort', cancel); resolve(); }, mode === 'ai-slow' ? 8000 : 300);
      if (signal?.aborted) cancel(); else signal?.addEventListener('abort', cancel, { once: true });
    });
    const text = '개발실의 모의 응답이에요. 질문은 외부로 전송되지 않았어요.';
    onText?.(text);
    return text;
  }
  let r;
  try {
    r = await fetch('/api/ai/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  } catch (e) {
    if (signal?.aborted) throw new AskError('abort', '멈췄어요.');
    throw new AskError('busy', '앱 서버와 연결이 끊겼어요.');
  }
  if (!r.ok) throw new AskError(r.status === 401 ? 'login' : 'other', (await r.text()) || '보내지 못했어요.');
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '', text = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let k;
      while ((k = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, k);
        buf = buf.slice(k + 1);
        if (!line.trim()) continue;
        const m = JSON.parse(line);
        if (m.d) { text += m.d; onText?.(text); }
        else if (m.error) {
          if (m.code === 'login') loadAI();
          throw new AskError(m.code, m.error);
        } else if (m.done) return text;
      }
    }
  } catch (e) {
    if (e instanceof AskError) throw e;
    if (signal?.aborted) throw new AskError('abort', '멈췄어요.');
    throw new AskError('busy', '답을 받는 중에 연결이 끊겼어요.');
  }
  if (signal?.aborted) throw new AskError('abort', '멈췄어요.');
  throw new AskError('busy', '답이 중간에 끊겼어요. 다시 해 주세요.');
}

/** 그날 문장 + 지금 표시를 담은 문맥 (ChatGPT가 매번 받음) */
export function dayInstructions(day, L) {
  const sents = day.sentences;
  const list = sents.map((s, k) => `${k + 1}. ${s.hi}\n   한국어: ${s.ko || '(없음)'}\n   단어 번호: ${wordsOf(s.hi).map((t, i) => `${t.text}@${i + 1}`).join(' ')}`).join('\n');
  const marks = sents.map((s) => toCode(sents, s.id, { pron: day.pron })).filter((c) => c.split('\n').length > 1).join('\n\n');
  return `너는 ${L.name} 선생님이야. 사용자는 한국어를 쓰는 학습자이고, ${L.app} 앱에서 하루 다섯 문장씩 공부하고 있어.
- 한국어로 답해. 핵심부터, 짧고 정확하게. 필요하면 목록으로.
- ${L.name} 단어나 예문은 원문 글자 그대로 쓰고 한국어 뜻을 붙여.${L.rom ? ' 발음이 필요하면 로마자로.' : ''}
- 확실하지 않은 건 지어내지 말고 그렇다고 말해.
- 질문 끝에 "(선택한 단어: …)"가 붙어 있으면 그 단어에 대한 질문이고, "(선택한 문장: N번 문장)"이면 그 문장에 대한 질문이야.

## 뜻·태그·메모 쓰는 법
${WRITE_RULES}

## 공부할 문장 만들기
사용자가 한국어 문장을 ${L.name}로 옮겨 달라고 하거나 공부할 문장을 만들어 달라고 하면, 그 문장들을 아래 형식의 코드 블록 하나에 넣어. 앱이 이 블록을 카드로 보여 주고 "문장에 넣기" 버튼을 붙여.
\`\`\`sentences
한국어 문장
${L.name} 문장

한국어 문장
${L.name} 문장
\`\`\`
- 한 문장에 두 줄(한국어 줄, ${L.name} 줄)이고 문장 사이는 빈 줄. 블록 안에는 번호·설명·발음 같은 다른 글을 쓰지 마.
- 한국어 줄은 사용자가 준 한국어가 있으면 그대로, 없으면 자연스러운 한국어 뜻.
- 블록 다음에 핵심 단어·문법을 짧게 설명하고, 끝에 "오늘 문장에 넣을까요?"라고 물어. 넣는 건 사용자가 앱의 버튼으로 해.
- 이미 오늘 문장에 있는 문장은 블록에 다시 넣지 마. 설명 중에 잠깐 드는 짧은 예시는 블록 없이 써도 돼.
${sents.length ? `- 오늘 문장은 ${sents.length}개야 (하루 목표 다섯 개).` : '- 오늘은 아직 문장이 없어. 오늘 공부할 문장을 만드는 걸 먼저 도와줘 (하루 목표 다섯 개).'}
${sents.length ? `
## 오늘 문장 고치기
사용자가 이미 있는 문장을 고쳐 달라고 하거나(단어 넣기·바꾸기, 더 자연스럽게, 틀린 곳 고치기 등) 네가 고친 문장을 권할 때는, 고친 문장을 아래 형식의 코드 블록에 넣어. fix- 뒤의 숫자는 아래 목록의 문장 번호야. 앱이 "그 번호 문장 고치기" 버튼을 붙여.
\`\`\`fix-1
한국어 문장
${L.name} 문장
\`\`\`
- 고칠 문장 하나에 블록 하나. 새 문장으로 따로 넣을 때만 sentences 블록을 써.
- 한국어 뜻이 그대로면 원래 한국어 줄을 그대로 써.
- 블록 다음에 무엇을 바꿨는지 짧게 설명하고, 끝에 "이렇게 고칠까요?"라고 물어. 고치는 건 사용자가 앱의 버튼으로 해.

## 표시 코드 넣기
앱은 문장 위에 단어 뜻·성별·원형, 구, 형광펜·밑줄·동그라미, 화살표, 끊어 읽기, 메모를 "표시 코드"로 표시해. 사용자가 표시해 달라거나, 표시 코드를 넣어/고쳐 달라거나, 설명한 내용을 표시로 정리해 달라고 하면 코드를 아래 형식의 코드 블록 하나에 써. 앱이 "표시 코드 창에 넣기" 버튼을 붙이고, 사용자가 바뀌는 것을 확인한 뒤 적용해.
\`\`\`dhcode
sentence 1
(아래 문법의 명령들)
\`\`\`
- 블록 안에는 아래 문법만 써. 설명은 # 주석이나 블록 밖에.
- 적용하면 블록에 쓴 문장의 표시 전체가 이 코드가 돼 (그 문장에서 코드에 없는 표시는 지워져). 그 문장에 지금 들어 있는 표시(아래 "지금 앱에 표시해 둔 내용") 중 남길 것도 빠짐없이 다시 써. 손대지 않을 문장은 블록에 쓰지 마.
- 이 대화에서 설명한 핵심을 표시로 옮겨: 단어 뜻, 구 뜻, 문법 관계는 화살표, 핵심 문법·용법은 메모.
- 사용자가 고른 단어가 있으면 그 부분을 중심으로 하되, 그 문장의 기존 표시는 그대로 남겨.
- 뜻·메모는 한국어로, 위의 "뜻·태그·메모 쓰는 법"대로 간결하게.${L.gender ? ' 명사는 성별(g=m/f)을 꼭.' : ''} 활용된 단어는 사전형을 lemma로. 뜻이 아닌 형태·문법 정보(${L.tagHint})는 tag로.
- 단어는 문장에 쓰인 글자 그대로 쓰고, 헷갈리면 위 목록의 @번호를 써.
- 블록 다음에 무엇을 표시했는지 한두 줄로 말해.

${specFor(L)}
` : ''}
## ${day.date} 공부하는 문장
${list || '(아직 문장이 없어요)'}
${marks ? `\n## 지금 앱에 표시해 둔 내용 (표시 코드)\n${marks}\n` : ''}${knownList(day.known) ? `\n${knownList(day.known)}\n` : ''}`;
}

// ── 대화는 기록 파일(서버)에 날짜마다 여러 개. 보낼 때는 최근 MAX_SEND개만
const MAX_SEND = 40;
const toInput = (m) => ({ role: m.role, text: m.sel ? `${m.text}\n\n(${m.sel})` : m.text });
/** 보낼 대화: 글이 있는 질문·답만, 맨 앞은 질문부터 */
function historyOf(msgs) {
  const h = msgs.filter((m) => (m.role === 'user' || m.role === 'assistant') && m.text).slice(-MAX_SEND);
  while (h[0]?.role === 'assistant') h.shift();
  return h.map(toInput);
}

/** 표시 코드 창의 "ChatGPT로 채우기": 지금 보고 있는 대화 + AI용 요청문 → 코드 */
export async function askForCode(day, sid, onText, signal) {
  const history = historyOf(P.date === day.date && P.cur ? P.cur.msgs : []);
  const input = [...history, { role: 'user', text: promptFor(day.sentences, sid, day.pron, C.L, day.known) }];
  const text = await streamChat({ instructions: dayInstructions(day, C.L), input }, onText, signal);
  return extractCode(text);
}
/** 고치기 블록(fix-N)이면 문장 번호 N, 아니면 0 */
export const fixNo = (lang) => Number(/^fix-(\d+)$/.exec(lang)?.[1] || 0);
const isSentBlock = (lang) => lang === 'sentences' || fixNo(lang) > 0;
/** 표시 코드 블록인지: dhcode 블록, 또는 이름 없는 블록이 sentence N 으로 시작 */
export const isMarkCode = (lang, lines) => lang === 'dhcode' || (!lang && /^\s*sentence\s+\d+\s*$/.test(lines.find((l) => l.trim() && !l.trim().startsWith('#')) || ''));
/** 답에서 코드 블록만 (여러 개면 이어 붙임, 문장·고치기 블록은 뺌). 없으면 답 전체 */
export function extractCode(t) {
  const blocks = fences(t).filter((f) => !isSentBlock(f.lang)).map((f) => f.lines.join('\n').trim());
  return (blocks.length ? blocks.join('\n\n') : String(t)).trim();
}
/** 답 속 코드 블록들 [{ lang, lines }] (닫히지 않은 블록은 끝까지). md()와 같은 순서로 셈 */
export function fences(src) {
  const lines = String(src).replace(/\r/g, '').split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const f = lines[i].match(/^\s*```\s*([\w-]*)/);
    if (!f) continue;
    const body = [];
    for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) body.push(lines[i]);
    out.push({ lang: f[1].toLowerCase(), lines: body });
  }
  return out;
}
/** 문장 블록 → [{ ko, hi }] (번호·글머리가 붙어 와도 떼어 냄) */
export function sentencePairs(lines) {
  return parsePaste(lines.map((l) => l.replace(/^\s*(\d+[.)]|[-*•])\s+/, '')).join('\n')).filter((p) => p.hi);
}

// ── 답 글자 → 화면 (마크다운 일부: 코드 블록·제목·목록(들여쓴 목록 포함)·인용·표·굵게·기울임·코드·링크). 먼저 전부 이스케이프
const LINK_RE = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>()]*[^\s<>().,!?;:'"])/g;
const aTag = (href, label) => `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
function styled(s) {
  return esc(s)
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*\w])\*([^*\s][^*\n]*?)\*(?!\w)/g, '$1<i>$2</i>');
}
function inline(s) {
  return String(s).split(/(`[^`\n]+`)/).map((part, k) => {
    if (k % 2) return `<code>${esc(part.slice(1, -1))}</code>`;
    let out = '', at = 0;
    for (const m of part.matchAll(LINK_RE)) {
      out += styled(part.slice(at, m.index)) + (m[2] ? aTag(m[2], styled(m[1])) : aTag(m[3], esc(m[3])));
      at = m.index + m[0].length;
    }
    return out + styled(part.slice(at));
  }).join('');
}
/** 목록 항목들 [{ d: 깊이, tag, text }] → 겹친 ul/ol */
function listHTML(items) {
  let html = '';
  const stack = [];
  for (const it of items) {
    while (stack.length && stack.at(-1).d > it.d) html += `</li></${stack.pop().tag}>`;
    const top = stack.at(-1);
    if (!top || it.d > top.d) { html += `<${it.tag}>`; stack.push({ d: it.d, tag: it.tag }); }
    else {
      html += '</li>';
      if (top.tag !== it.tag) { html += `</${top.tag}><${it.tag}>`; top.tag = it.tag; }
    }
    html += `<li>${inline(it.text)}`;
  }
  while (stack.length) html += `</li></${stack.pop().tag}>`;
  return html;
}
const depthOf = (indent) => (indent < 2 ? 0 : indent < 5 ? 1 : 2);

/** 답 → 메모에 넣을 글 (메모 서식: **굵게** *기울임* 줄 앞 "- " 글머리). 문장·고치기·표시 코드 블록은 뺌
 * keepCode: 복사용 — 코드 블록도 내용만 남김 */
export function mdToMemo(src, { keepCode = false } = {}) {
  const out = [];
  const lines = String(src).replace(/\r/g, '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i], m;
    const f = line.match(/^\s*```\s*([\w-]*)/);
    if (f) {
      const body = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) body.push(lines[i]);
      const lang = f[1].toLowerCase();
      if (keepCode || !(isSentBlock(lang) || isMarkCode(lang, body))) out.push(...body);
      continue;
    }
    if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) continue;
    if (/^\s*\|.*\|\s*$/.test(line)) { out.push(line.trim().slice(1, -1).split('|').map((c) => c.trim()).filter(Boolean).join(' · ')); continue; }
    if ((m = line.match(/^\s*#{1,6}\s+(.*)$/))) { out.push(`**${m[1].replace(/\*\*/g, '').trim()}**`); continue; }
    if ((m = line.match(/^\s*>\s?(.*)$/))) line = m[1];
    if ((m = line.match(/^\s*[-*•]\s+(.*)$/))) line = `- ${m[1]}`;
    else if ((m = line.match(/^\s*(\d+[.)])\s+(.*)$/))) line = `${m[1]} ${m[2]}`;
    out.push(line.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)').replace(/`([^`\n]+)`/g, '$1').trimEnd());
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
/** 복사용 글: 코드 블록 기호·굵게 기호 없이 */
export const mdPlain = (src) => mdToMemo(src, { keepCode: true }).replace(/\*\*([^*\n]+)\*\*/g, '$1');
/** opts.block(lang, lines, n): 코드 블록을 다르게 그리기 (n: 답 속 몇 번째 블록, fences()와 같음). null이면 보통 코드 */
export function md(src, opts = {}) {
  const lines = String(src).replace(/\r/g, '').split('\n');
  const out = [];
  let para = [], list = null, quote = null, fenceNo = 0;
  const flushPara = () => { if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; };
  const flushList = () => { if (list) out.push(listHTML(list)); list = null; };
  const flushQuote = () => { if (quote) out.push(`<blockquote>${quote.map(inline).join('<br>')}</blockquote>`); quote = null; };
  const flush = () => { flushPara(); flushList(); flushQuote(); };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(/^\s*```\s*([\w-]*)/);
    if (fence) {
      flush();
      const code = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]);
      out.push(opts.block?.(fence[1].toLowerCase(), code, fenceNo) ?? `<pre><code>${esc(code.join('\n'))}</code></pre>`);
      fenceNo++;
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      flush();
      const rows = [];
      for (; i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]); i++) rows.push(lines[i]);
      i--;
      const cells = (r) => r.trim().slice(1, -1).split('|').map((c) => c.trim());
      const body = rows.filter((r) => !/^\s*\|[\s:|-]+\|\s*$/.test(r)).map(cells);
      const [head, ...rest] = body;
      out.push(`<table><thead><tr>${(head || []).map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rest.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    const h = line.match(/^\s*#{1,6}\s+(.*)$/);
    if (h) { flush(); out.push(`<h4>${inline(h[1])}</h4>`); continue; }
    const q = line.match(/^\s*>\s?(.*)$/);
    if (q) { flushPara(); flushList(); (quote ||= []).push(q[1]); continue; }
    flushQuote();
    const ul = line.match(/^(\s*)[-*•]\s+(.*)$/), ol = line.match(/^(\s*)\d+[.)]\s+(.*)$/);
    if (ul || ol) {
      flushPara();
      const [, indent, text] = ul || ol;
      (list ||= []).push({ d: list.length ? depthOf(indent.replace(/\t/g, '    ').length) : 0, tag: ul ? 'ul' : 'ol', text });
      continue;
    }
    if (!line.trim()) { flush(); continue; }
    if (list && /^\s{2,}\S/.test(line)) { list[list.length - 1].text += ' ' + line.trim(); continue; }
    flushList();
    para.push(line);
  }
  flush();
  return out.join('');
}

// ───────────────────────── 설정: ChatGPT 연결 카드
export function settingsHTML() {
  return `<section class="set" id="set-ai">
    <h2>ChatGPT 연결</h2>
    <div class="ai-card"></div>
  </section>`;
}
export function bindSettings(root) {
  const card = root.querySelector('#set-ai .ai-card');
  if (!card) return;
  let modelsShown = false;
  const draw = () => {
    if (!card.isConnected) { listeners.delete(draw); return; }
    if (!ai.connected) {
      modelsShown = false;
      card.innerHTML = `
        <button class="btn gpt" data-ai="login">${GPT_MARK}ChatGPT로 계속하기</button>
        <p class="ai-note">질문할 때 그날 문장과 표시가 OpenAI로 보내져요. 로그인 정보는 이 컴퓨터에만 저장되고, 다른 컴퓨터와 연동되지 않아요.</p>`;
      return;
    }
    if (modelsShown) return;
    modelsShown = true;
    card.innerHTML = `
      <div class="ai-who">${GPT_MARK}<div><b>${esc(ai.name || 'ChatGPT')}</b><span>${esc(ai.email || '')}</span></div></div>
      <div class="ai-opts">
        <label class="ai-lab" for="ai-model-sel">모델</label><select id="ai-model-sel" data-ai="model" disabled><option>불러오는 중…</option></select>
        <span class="ai-lab eff-lab" data-eff hidden>생각 깊이</span><div class="eff" data-eff hidden></div>
      </div>
      <p class="ai-msg" hidden></p>
      <div class="ai-links"><a href="${esc(ai.usageUrl)}" target="_blank" rel="noopener">사용량 관리</a><button class="btn ghost danger-text" data-ai="logout">연결 끊기</button></div>`;
    const sel = card.querySelector('[data-ai="model"]'), msg = card.querySelector('.ai-msg');
    fetch('/api/ai/models').then(async (r) => {
      if (!r.ok) throw new Error(await r.text());
      const { models, model, effort } = await r.json();
      modelList = models;
      ai.effort = effort || '';
      sel.innerHTML = models.map((m) => `<option value="${esc(m.id)}" ${m.id === model ? 'selected' : ''}>${esc(m.name)}</option>`).join('');
      sel.disabled = !models.length;
      drawEffort(model);
    }).catch((e) => {
      sel.innerHTML = '<option>목록을 못 불러왔어요</option>';
      msg.hidden = false;
      msg.textContent = e.message || '모델 목록을 불러오지 못했어요.';
    });
  };
  listeners.add(draw);
  card.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ai]');
    if (b?.dataset.ai === 'login') startLogin();
    if (b?.dataset.ai === 'logout') logout();
  });
  let modelList = [];
  const drawEffort = (modelId) => {
    const m = modelList.find((x) => x.id === modelId);
    const show = !!m?.efforts?.length;
    card.querySelectorAll('[data-eff]').forEach((el) => { el.hidden = !show; });
    if (show) mountEffort(card.querySelector('.eff'), m);
  };
  card.addEventListener('change', async (e) => {
    if (e.target.dataset.ai !== 'model') return;
    drawEffort(e.target.value);
    try { Object.assign(ai, await C.api('PUT', '/api/ai/model', { model: e.target.value })); C.toast('모델을 바꿨어요'); } catch {}
  });
  draw();
}
// 생각 깊이 슬라이더 (설정 · 패널 모델 메뉴 공용): 그 모델이 받는 단계만. 고른 게 없으면(또는 그 모델이 안 받으면)
// 모델 기본값에 "기본" 표시, ↺ 로 기본으로. onSaved: 저장한 뒤 (패널 머리 다시 그리기 등)
function mountEffort(box, m, onSaved) {
  const L = m.efforts, n = L.length;
  const chosen = L.includes(ai.effort) ? ai.effort : '';
  const start = Math.max(0, L.indexOf(chosen || m.defaultEffort || L[0]));
  let pos = start, saved = start, saving = false;
  box.innerHTML = `
    <div class="eff-top"><b class="eff-name"></b><span class="eff-def" ${chosen ? 'hidden' : ''}>기본</span><span class="sp"></span>
      <button class="eff-reset" title="기본으로" ${chosen ? '' : 'hidden'}><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3.2 8a4.8 4.8 0 1 0 1.5-3.5M3.2 2.6v2.6h2.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>
    <div class="eff-track" role="slider" tabindex="0" aria-label="생각 깊이" aria-valuemin="0" aria-valuemax="${n - 1}">
      <div class="eff-fill"></div>${L.map((_, k) => `<i style="--p:${n > 1 ? k / (n - 1) : 1}"></i>`).join('')}<span class="eff-knob"></span>
    </div>`;
  const track = box.querySelector('.eff-track'), name = box.querySelector('.eff-name'), dots = [...track.querySelectorAll('i')];
  const keepModel = (r) => { const model = ai.model; Object.assign(ai, r); ai.model ||= model; };
  const setPos = (k) => {
    pos = Math.max(0, Math.min(n - 1, k));
    box.style.setProperty('--p', n > 1 ? pos / (n - 1) : 1);
    box.classList.toggle('ultra', L[pos] === 'ultra');
    name.textContent = effortName(L[pos]);
    dots.forEach((d, j) => d.classList.toggle('on', j <= pos));
    track.setAttribute('aria-valuenow', pos);
    track.setAttribute('aria-valuetext', name.textContent);
  };
  const commit = async () => {
    if (pos === saved || saving) return;
    saving = true;
    try {
      keepModel(await C.api('PUT', '/api/ai/effort', { effort: L[pos] }));
      saved = pos;
      box.querySelector('.eff-def').hidden = true;
      box.querySelector('.eff-reset').hidden = false;
      C.toast(`생각 깊이: ${effortName(L[pos])}`);
      onSaved?.();
    } catch { setPos(saved); }
    saving = false;
    if (pos !== saved) commit(); // 저장하는 사이에 또 움직였으면
  };
  const commitSoon = debounce(commit, 400);
  const at = (x) => { const r = track.getBoundingClientRect(); return Math.round(((x - r.left - 11) / Math.max(1, r.width - 22)) * (n - 1)); };
  track.addEventListener('pointerdown', (e) => { track.setPointerCapture(e.pointerId); track.classList.add('drag'); setPos(at(e.clientX)); });
  track.addEventListener('pointermove', (e) => { if (track.hasPointerCapture(e.pointerId)) setPos(at(e.clientX)); });
  const up = () => { track.classList.remove('drag'); commit(); };
  track.addEventListener('pointerup', up);
  track.addEventListener('pointercancel', up);
  track.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
    const k = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : step != null ? pos + step : null;
    if (k == null) return;
    e.preventDefault();
    e.stopPropagation();
    setPos(k);
    commitSoon();
  });
  box.querySelector('.eff-reset').addEventListener('click', async () => {
    try { keepModel(await C.api('PUT', '/api/ai/effort', { effort: '' })); C.toast('생각 깊이를 기본으로 돌렸어요'); } catch { return; }
    mountEffort(box, m, onSaved);
    onSaved?.();
  });
  setPos(start);
}
const EFFORT_NAMES = { none: '안 함', minimal: '최소', low: '낮음', medium: '보통', high: '높음', xhigh: '매우 높음', max: '최대', ultra: '울트라' };
const effortName = (v) => EFFORT_NAMES[v] || v;
const GPT_MARK = `<svg class="gpt-mark" viewBox="0 0 16 16" aria-hidden="true"><path d="M6.5 1.8l1.1 3.1 3.1 1.1-3.1 1.1-1.1 3.1-1.1-3.1-3.1-1.1 3.1-1.1zM12 9.2l.6 1.7 1.7.6-1.7.6-.6 1.7-.6-1.7-1.7-.6 1.7-.6z" fill="currentColor"/></svg>`;

// ───────────────────────── 날짜 화면 옆 질문 패널
// 대화는 날짜마다 여러 개(서버 기록 파일). P.cur = 보고 있는 대화 { id(저장 전 null), title, msgs }
let panel; // #ai (index.html)
const P = { date: null, chats: [], cur: null, busy: null, sel: null, pointerAt: 0, count: -1, loadSeq: 0, loading: false, edit: -1, picked: null };
const newChat = () => ({ id: null, title: '', msgs: [] });
// 같은 언어의 날짜 이동·새로고침에서는 유지하고, 언어 전환 시 이전 열림 상태를 버린다.
let panelOpen = false;
const isOpen = () => panelOpen;
function setOpen(v) {
  panelOpen = v;
  try {
    if (v) localStorage.setItem('ai-open', C.L.id);
    else localStorage.removeItem('ai-open');
  } catch {}
}
const curKey = (date) => `ai-cur:${C.L.id}:${date}`;
// 문장이 없는 날은 문장 만들기부터 (하루 공부의 첫 단계), 있으면 공부한 문장 이야기
const SUGGEST_MAKE = ['일상에서 자주 쓰는 문장 5개 추천해 줘', '오늘 있었던 일을 말할 때 쓸 만한 문장 5개 만들어 줘', '초급자가 꼭 알아야 할 표현으로 문장 5개 만들어 줘'];
const SUGGEST_STUDY = ['오늘 문장 문법을 하나씩 설명해 줘', '오늘 문장 표시해 줘 (단어 뜻·문법)', '헷갈리기 쉬운 단어를 정리해 줘', '오늘 표현으로 비슷한 예문 3개 만들어 줘', '오늘 문장으로 작문 퀴즈 내 줘 (한국어를 보여 주고 내가 옮기면 고쳐 줘)'];
// 고른 문장·단어만 붙이고 질문을 비워 보내면 이 질문으로
const DEFAULT_Q = { sent: '이 문장을 자세히 설명해 줘 (문장 구조, 핵심 단어, 문법)', word: '이 단어를 자세히 설명해 줘 (뜻, 형태, 쓰임)' };
const VOCAB_Q = '위 답에서 설명한 단어를 단어장에 넣을 수 있게 표시 코드로 정리해 줘 (단어 뜻·성별·원형)';
const PH_MAKE = '한국어 문장이나 주제를 적어 보세요';
const PH_STUDY = '질문하기';
const normHi = (s) => String(s).replace(/\s+/g, ' ').trim().toLowerCase();
const dayLabel = (date) => (date === todayStr() ? '오늘' : fmtDate(date, 'short'));
const titleOf = (msgs) => (msgs.find((m) => m.role === 'user')?.text || '').replace(/\s+/g, ' ').trim().slice(0, 40);
const svg = (d, w = 1.4) => `<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const IC = {
  chev: svg('m4.5 6.2 3.5 3.5 3.5-3.5', 1.5),
  list: svg('M3 8a5 5 0 1 0 1.5-3.55M3 2.8v2.6h2.6M8 5.2V8l2 1.3').replace(/13/g, '15'),
  plus: svg('M8 3.2v9.6M3.2 8h9.6').replace(/13/g, '15'),
  trash: svg('M2.8 4.5h10.4M6.3 4.5V3h3.4v1.5M4.2 4.5l.6 8.5h6.4l.6-8.5', 1.3),
  check: svg('m3.5 8.4 3 3 6-6.4', 1.7),
  down: svg('M8 3v10M3.8 8.8 8 13l4.2-4.2', 1.6).replace(/13"/g, '15"'),
  copy: svg('M5.2 6.6a1.4 1.4 0 0 1 1.4-1.4h5.2a1.4 1.4 0 0 1 1.4 1.4v5.2a1.4 1.4 0 0 1-1.4 1.4H6.6a1.4 1.4 0 0 1-1.4-1.4zM10.8 5.2V4a1.4 1.4 0 0 0-1.4-1.4H4A1.4 1.4 0 0 0 2.6 4v5.4A1.4 1.4 0 0 0 4 10.8h1.2', 1.3),
  redo: svg('M12.8 8a4.8 4.8 0 1 1-1.5-3.5M12.8 2.6v2.6h-2.6'),
  edit: svg('M10.6 2.9l2.5 2.5-7.6 7.6-3.2.7.7-3.2zM9.2 4.3l2.5 2.5', 1.3),
  memo: svg('M3.5 2.5h9v11h-9zM5.8 5.6h4.4M5.8 8h4.4M5.8 10.4h2.6', 1.3),
  book: svg('M3 2.4h7.6a1.6 1.6 0 0 1 1.6 1.6v9.6H4.6A1.6 1.6 0 0 1 3 12zM3 12a1.6 1.6 0 0 1 1.6-1.6h7.6', 1.3),
};

export function initAI(ctx) {
  C = ctx;
  try { setOpen(localStorage.getItem('ai-open') === C.L.id); } catch {}
  // 로그인 창에서 돌아오면 그 창이 알려 줌. 알림이 안 오면(다른 브라우저 등) 앱 창으로 돌아올 때 다시 확인
  try { new BroadcastChannel('dh-ai').onmessage = () => { loggingIn = false; loadAI(); }; } catch {}
  window.addEventListener('focus', () => { if (loggingIn) { loggingIn = false; loadAI(); } });
  panel = document.getElementById('ai');
  panel.innerHTML = `
    <div class="ai-grip" title="너비 조절"></div>
    <div class="ai-h">
      <button class="ai-model" data-ai="models" title="모델·생각 깊이">${GPT_MARK}<b>ChatGPT</b><span class="ai-eff"></span>${IC.chev}</button>
      <span class="sp"></span>
      <button class="ibtn" data-ai="history" title="대화 목록">${IC.list}</button>
      <button class="ibtn" data-ai="new" title="새 대화">${IC.plus}</button>
      <button class="ibtn" data-ai="close" title="닫기 (Ctrl+J)">✕</button>
    </div>
    <div class="ai-log" aria-live="polite"></div>
    <div class="ai-dock"><button class="ai-down" data-ai="down" title="맨 아래로" hidden>${IC.down}</button></div>
    <div class="ai-foot">
      <div class="ai-sel" hidden><span></span><button class="ai-a" data-ai="explain">설명</button><button class="ibtn" data-ai="unsel" title="선택 빼기">✕</button></div>
      <div class="ai-box"><textarea rows="1" placeholder="${PH_STUDY}" spellcheck="false"></textarea>
        <button class="ai-send" data-ai="send" title="보내기 (Enter) · 멈추기 (Esc)"><svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M8 13V3M3.8 7.2 8 3l4.2 4.2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>
      <div class="ai-plan">ChatGPT 요금제 사용 중 · <a href="${esc(ai.usageUrl)}" target="_blank" rel="noopener">사용량 관리</a></div>
    </div>
    <div class="ai-menu" hidden></div>`;
  if (C.labMode) panel.querySelector('.ai-plan').textContent = '개발실 모의 대화 · 외부 전송과 요금 없음';
  const ta = panel.querySelector('textarea');
  ta.addEventListener('input', () => grow(ta));
  ta.addEventListener('keydown', (e) => {
    e.stopPropagation(); // 앱 단축키가 끼어들지 않게 (패널 단축키만 따로)
    if (hotkey(e)) return;
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(ta.value); }
  });
  document.addEventListener('keydown', hotkey);
  // 답 속에서 끌어 고른 글: "메모에 넣기"가 그 부분만 넣음 (버튼을 누르기 직전의 선택)
  panel.addEventListener('pointerdown', (e) => {
    P.pointerAt = Date.now();
    const s = getSelection(), node = s?.rangeCount && !s.isCollapsed ? s.getRangeAt(0).commonAncestorContainer : null;
    const host = node && (node.nodeType === 1 ? node : node.parentElement)?.closest('.ai-m.bot');
    if (!e.target.closest('.ai-menu')) P.picked = host && panel.contains(host) ? { k: Number(host.dataset.k), text: s.toString().trim() } : null;
    if (!e.target.closest('.ai-menu, [data-ai="models"], [data-ai="history"], [data-ai="tomemo-menu"]')) closeMenu();
  }, true);
  document.addEventListener('pointerdown', (e) => { if (!panel.contains(e.target)) closeMenu(); });
  panel.addEventListener('click', onClick);
  panel.addEventListener('keydown', (e) => { // 질문 고치기 칸: Enter 보내기
    if (!e.target.matches('.ai-edit textarea')) return;
    e.stopPropagation();
    if (hotkey(e)) return;
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); editSend(P.edit, e.target.value); }
  });
  panel.addEventListener('input', (e) => { if (e.target.matches('.ai-edit textarea')) grow(e.target); });
  panel.querySelector('.ai-log').addEventListener('scroll', drawDown, { passive: true });
  initGrip();
  listeners.add(() => { if (!panel.hidden) { drawHead(); drawLog(); } });
}
const grow = (ta) => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 180) + 'px'; };

// 단축키: Ctrl+J 패널 열고 닫기 · Esc 메뉴 닫기 / 질문 고치기 취소 / 답 멈추기(패널 안이나 아무것도 안 고른 상태에서)
function hotkey(e) {
  if (e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === 'j' && C.getDay()) {
    e.preventDefault();
    toggleAI();
    return true;
  }
  if (e.key !== 'Escape' || e.isComposing) return false;
  if (!panel.querySelector('.ai-menu').hidden) { closeMenu(); return true; }
  if (P.edit >= 0 && panel.contains(e.target)) { P.edit = -1; drawLog(); return true; }
  const free = panel.contains(e.target) || e.target === document.body;
  if (P.busy && free && !document.querySelector('.overlay') && document.getElementById('pop')?.hidden !== false) { P.busy.abort(); return true; }
  return false;
}

// 패널 너비: 왼쪽 가장자리를 끌어서 (이 브라우저에 기억), 두 번 누르면 원래대로
function initGrip() {
  const grip = panel.querySelector('.ai-grip');
  const clamp = (w) => Math.round(Math.min(Math.max(320, w), Math.max(320, Math.min(760, innerWidth - 360))));
  try { const w = Number(localStorage.getItem('ai-w')); if (w) panel.style.setProperty('--ai-w', clamp(w) + 'px'); } catch {}
  grip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    document.body.classList.add('ai-resizing');
    const right = panel.getBoundingClientRect().right;
    const move = (ev) => panel.style.setProperty('--ai-w', clamp(right - ev.clientX) + 'px');
    const up = () => {
      grip.removeEventListener('pointermove', move);
      document.body.classList.remove('ai-resizing');
      const w = parseInt(panel.style.getPropertyValue('--ai-w'), 10);
      try { if (w) localStorage.setItem('ai-w', w); } catch {}
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up, { once: true });
    grip.addEventListener('pointercancel', up, { once: true });
  });
  grip.addEventListener('dblclick', () => { panel.style.removeProperty('--ai-w'); try { localStorage.removeItem('ai-w'); } catch {} });
}

// ── 대화 불러오기·저장
// 예전(이 브라우저에만 보관하던) 대화는 처음 한 번 기록 파일로 옮김
let migrating = null;
function migrateLocal() {
  return (migrating ||= (async () => {
    const pre = `ai-chat:${C.L.id}:`;
    let keys = [];
    try { keys = Object.keys(localStorage).filter((k) => k.startsWith(pre)); } catch { return; }
    for (const k of keys) {
      const date = k.slice(pre.length);
      let msgs = [];
      try { msgs = JSON.parse(localStorage.getItem(k) || '[]'); } catch {}
      msgs = (Array.isArray(msgs) ? msgs : []).filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text);
      try {
        if (msgs.length) await C.api('POST', `/api/day/${date}/chats`, { title: titleOf(msgs), msgs });
        localStorage.removeItem(k);
      } catch { migrating = null; return; } // 다음에 다시
    }
  })());
}
async function openDate(date) {
  const seq = ++P.loadSeq;
  Object.assign(P, { date, chats: [], cur: newChat(), loading: true, edit: -1 });
  drawLog();
  try {
    await migrateLocal();
    const r = await C.api('GET', `/api/day/${date}/chats`);
    if (seq !== P.loadSeq) return;
    P.chats = r.chats;
  } catch { if (seq !== P.loadSeq) return; }
  let want = 0;
  try { want = Number(localStorage.getItem(curKey(date))) || 0; } catch {}
  P.cur = P.chats.find((c) => c.id === want) || P.chats[0] || newChat();
  P.loading = false;
  drawLog();
}
function rememberCur() {
  try { if (P.cur?.id) localStorage.setItem(curKey(P.date), P.cur.id); else localStorage.removeItem(curKey(P.date)); } catch {}
}
/** 대화 저장 (처음이면 만들기). 같은 대화의 저장은 차례대로 */
function persist(chat, date) {
  const msgs = chat.msgs.filter((m) => (m.role === 'user' || m.role === 'assistant') && m.text)
    .map(({ role, text, sel, stopped, added, fixed }) => ({ role, text, sel, stopped, added, fixed }));
  chat.title ||= titleOf(msgs);
  chat.saving = (chat.saving || Promise.resolve()).then(async () => {
    if (!chat.id && !msgs.length) return;
    try {
      const payload = { title: chat.title, msgs };
      const oldId = chat.id;
      const create = () => C.api('POST', `/api/day/${date}/chats`, payload);
      let r;
      try {
        r = oldId ? await C.api('PUT', `/api/chats/${oldId}`, { ...payload, revision: chat.revision }) : await create();
      } catch (e) {
        // 다른 창이 고쳤거나 지웠으면 양쪽 기록을 보호하기 위해 새 대화에 보관.
        if (!oldId || (e.status !== 409 && e.status !== 404) || e.message === 'lang') throw e;
        r = await create();
        C.toast('이 창의 내용은 새 대화에 저장했어요');
      }
      Object.assign(chat, { id: r.id, revision: r.revision, created_at: r.created_at, updated_at: r.updated_at });
      if (oldId !== chat.id && P.date === date) P.chats = [chat, ...P.chats.filter((c) => c !== chat)];
      if (P.cur === chat) rememberCur();
      if (oldId && oldId !== chat.id && P.date === date) {
        const saved = await C.api('GET', `/api/day/${date}/chats`).catch(() => null);
        const original = saved?.chats.find((c) => c.id === oldId);
        if (P.date === date && original && !P.chats.some((c) => c.id === oldId)) P.chats.push(original);
        if (P.date === date && menuOpen('history')) openHistory();
      }
    } catch {} // api()가 알림을 띄움
  });
  return chat.saving;
}
function showChat(chat) {
  if (P.busy) return;
  P.cur = chat;
  P.edit = -1;
  rememberCur();
  drawLog();
  panel.querySelector('textarea').focus();
}
async function deleteChat(id) {
  const chat = P.chats.find((c) => c.id === id);
  if (!chat || (P.busy && P.cur === chat) || !(await ask('이 대화를 지울까요?', { ok: '삭제', danger: true }))) return;
  try { await C.api('DELETE', `/api/chats/${id}`); } catch { return; }
  P.chats = P.chats.filter((c) => c !== chat);
  if (P.cur === chat) { P.cur = P.chats[0] || newChat(); rememberCur(); drawLog(); }
  if (!panel.querySelector('.ai-menu').hidden) openHistory();
}

// ── 머리: 모델 이름(+생각 깊이) · 날짜
let models = null, pickedModel = null; // [{ id, name, efforts, defaultEffort }] · 서버가 고른 모델(따로 안 골랐을 때)
async function loadModels() {
  const r = await fetch('/api/ai/models');
  if (!r.ok) throw new Error((await r.text()) || '모델 목록을 불러오지 못했어요.');
  const j = await r.json();
  models = j.models;
  pickedModel = j.model;
  ai.model = j.model;
  ai.effort = j.effort || '';
  return models;
}
let modelsTried = false;
function drawHead() {
  if (!panel) return;
  const m = models?.find((x) => x.id === (ai.model || pickedModel));
  const btn = panel.querySelector('[data-ai="models"]');
  btn.querySelector('b').textContent = ai.connected && m ? m.name : 'ChatGPT';
  btn.querySelector('.ai-eff').textContent = ai.connected && m?.efforts?.includes(ai.effort) ? effortName(ai.effort) : '';
  btn.disabled = !ai.connected || !!C.labMode;
  btn.classList.toggle('ultra', ai.effort === 'ultra' && !!m?.efforts?.includes('ultra'));
  panel.querySelector('[data-ai="history"]').disabled = !ai.connected;
  panel.querySelector('[data-ai="new"]').disabled = !ai.connected;
  if (ai.connected && !C.labMode && !models && !modelsTried) { modelsTried = true; loadModels().then(drawHead, () => {}); }
}

// ── 작은 메뉴 (모델 · 대화 목록 · 메모 넣을 문장)
function openMenu(anchor, html, kind) {
  const menu = panel.querySelector('.ai-menu');
  menu.innerHTML = html;
  menu.dataset.kind = kind;
  menu.hidden = false;
  const pr = panel.getBoundingClientRect(), ar = anchor.getBoundingClientRect();
  const left = Math.min(Math.max(8, ar.left - pr.left), pr.width - menu.offsetWidth - 8);
  let top = ar.bottom - pr.top + 4;
  if (top + menu.offsetHeight > pr.height - 8) top = Math.max(8, ar.top - pr.top - menu.offsetHeight - 4);
  Object.assign(menu.style, { left: `${left}px`, top: `${top}px` });
}
const menuOpen = (kind) => { const m = panel.querySelector('.ai-menu'); return !m.hidden && m.dataset.kind === kind; };
function closeMenu() { const m = panel?.querySelector('.ai-menu'); if (m) m.hidden = true; }
async function openModels(anchor, refresh = false) {
  if (!refresh && menuOpen('models')) return closeMenu();
  if (!models) {
    try { await loadModels(); } catch (e) { return C.toast(esc(e.message)); }
  }
  const cur = ai.model || pickedModel;
  const m = models.find((x) => x.id === cur);
  const effs = m?.efforts || [];
  const html = `<div class="aim-sec">모델</div>
    ${models.map((x) => `<button class="aim-row${x.id === cur ? ' on' : ''}" data-ai="pickmodel" data-v="${esc(x.id)}"><span>${esc(x.name)}</span>${x.id === cur ? IC.check : ''}</button>`).join('')}
    ${effs.length ? '<div class="aim-sec">생각 깊이</div><div class="aim-eff"><div class="eff"></div></div>' : ''}`;
  if (refresh && menuOpen('models')) panel.querySelector('.ai-menu').innerHTML = html;
  else openMenu(anchor, html, 'models');
  const box = panel.querySelector('.ai-menu .eff');
  if (box) mountEffort(box, m, drawHead);
}
const timeOf = (c) => (c.updated_at || '').slice(11, 16);
function openHistory(anchor = panel.querySelector('[data-ai="history"]'), refresh = true) {
  if (!refresh && menuOpen('history')) return closeMenu();
  const rows = P.chats.map((c) => `<div class="aim-chat${c === P.cur ? ' on' : ''}">
      <button class="aim-open" data-ai="openchat" data-id="${c.id}"><span>${esc(c.title || '새 대화')}</span><small>${timeOf(c)} · 질문 ${c.msgs.filter((m) => m.role === 'user').length}개</small></button>
      <button class="ibtn" data-ai="delchat" data-id="${c.id}" title="삭제">${IC.trash}</button></div>`).join('');
  const html = `<div class="aim-sec">${esc(dayLabel(P.date))} 대화</div>${rows || '<div class="aim-none">대화 없음</div>'}
    <button class="aim-row aim-new" data-ai="new">${IC.plus}<span>새 대화</span></button>`;
  if (refresh && menuOpen('history')) { panel.querySelector('.ai-menu').innerHTML = html; return; }
  openMenu(anchor, html, 'history');
}
function openMemoMenu(btn, k) {
  if (menuOpen('memo') && panel.querySelector('.ai-menu').dataset.k === String(k)) return closeMenu();
  const sents = C.getDay()?.sentences || [];
  openMenu(btn, `<div class="aim-sec">메모에 넣기</div>${sents.map((s, i) =>
    `<button class="aim-row aim-sent" data-ai="tomemo" data-mk="${k}" data-sid="${s.id}"><b>${i + 1}</b><span lang="${C.L.html}">${esc(s.hi)}</span></button>`).join('')}`, 'memo');
  panel.querySelector('.ai-menu').dataset.k = k;
}

async function onClick(e) {
  const b = e.target.closest('[data-ai]');
  if (!b || b.disabled) return;
  const act = b.dataset.ai;
  const k = Number(b.closest('[data-k]')?.dataset.k);
  const msg = P.cur?.msgs[k];
  const ta = panel.querySelector('textarea');
  if (act === 'close') return toggleAI(false);
  if (act === 'login') return startLogin();
  if (act === 'send') return P.busy ? P.busy.abort() : send(ta.value);
  if (act === 'ask') return send(b.textContent);
  if (act === 'explain') return send('');
  if (act === 'unsel') { P.sel = null; drawSel(); return; }
  if (act === 'down') { const log = panel.querySelector('.ai-log'); log.scrollTo({ top: log.scrollHeight, behavior: 'smooth' }); return; }
  if (act === 'models') return openModels(b);
  if (act === 'history') return openHistory(b, false);
  if (act === 'pickmodel') {
    if (b.dataset.v === (ai.model || pickedModel)) return;
    try { Object.assign(ai, await C.api('PUT', '/api/ai/model', { model: b.dataset.v })); ai.model = b.dataset.v; } catch { return; }
    drawHead();
    return openModels(b, true);
  }
  if (act === 'new') {
    closeMenu();
    if (P.busy || P.loading) return;
    if (P.cur?.msgs.length) showChat(newChat());
    else ta.focus();
    return;
  }
  if (act === 'openchat') { closeMenu(); const c = P.chats.find((x) => x.id === Number(b.dataset.id)); if (c && c !== P.cur) showChat(c); return; }
  if (act === 'delchat') return deleteChat(Number(b.dataset.id));
  if (act === 'copy') {
    try { await navigator.clipboard.writeText(msg.role === 'assistant' ? mdPlain(msg.text) : msg.text); C.toast('복사했어요'); } catch { C.toast('복사하지 못했어요'); }
    return;
  }
  if (act === 'regen' || act === 'retry') return regenerate();
  if (act === 'edit') {
    if (P.busy) return;
    P.edit = k;
    drawLog();
    const t = panel.querySelector('.ai-edit textarea');
    if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); grow(t); }
    return;
  }
  if (act === 'editcancel') { P.edit = -1; return drawLog(); }
  if (act === 'editsend') return editSend(k, panel.querySelector('.ai-edit textarea')?.value);
  if (act === 'tomemo-menu') {
    const sents = C.getDay()?.sentences || [];
    if (sents.length === 1) return toMemo(k, sents[0].id);
    return openMemoMenu(b, k);
  }
  if (act === 'tomemo') { closeMenu(); return toMemo(Number(b.dataset.mk), Number(b.dataset.sid)); }
  if (act === 'vocab') return send(VOCAB_Q);
  if (act === 'add') return addSentences(k, Number(b.dataset.b), b);
  if (act === 'fix') return fixSentence(k, Number(b.dataset.b), b);
  if (act === 'mark') {
    const f = fences(msg?.text || '')[Number(b.dataset.b)];
    if (!f) return;
    if (!C.getDay()?.sentences.length) return C.toast('문장을 먼저 넣어 주세요');
    return C.openCode(null, { code: f.lines.join('\n').trim() });
  }
}

/** 답 → 문장 메모 끝에 덧붙임 (답 속에서 일부를 끌어 골랐으면 그 부분만) */
async function toMemo(k, sid) {
  const m = P.cur?.msgs[k];
  const n = C.getDay()?.sentences.findIndex((s) => s.id === sid) ?? -1;
  if (!m || n < 0) return;
  const text = P.picked?.k === k && P.picked.text ? P.picked.text : mdToMemo(m.text);
  if (!text) return C.toast('넣을 내용이 없어요');
  try { await C.appendNote(sid, text); } catch { return; }
  C.toast(`${n + 1}번 메모에 넣었어요`);
}

/** 답 속 문장 블록 → 그 날짜 문장으로 넣기 (기존 붙여넣기와 같은 길) */
async function addSentences(k, n, btn) {
  const chat = P.cur, date = P.date, m = chat?.msgs[k];
  const f = m && fences(m.text)[n];
  const pairs = f?.lang === 'sentences' ? sentencePairs(f.lines) : [];
  if (!pairs.length || P.busy) return;
  btn.disabled = true;
  let day;
  try { day = await C.api('POST', `/api/day/${date}/import`, { text: pairs.map((p) => `${p.ko}\t${p.hi}`).join('\n') }); }
  catch { btn.disabled = false; return; }
  m.added = [...new Set([...(m.added || []), n])];
  persist(chat, date);
  C.toast(`${dayLabel(date)} 문장에 ${pairs.length}개를 넣었어요`);
  C.dayChanged(day); // 날짜 화면을 다시 그림 → syncAI → 문장 수가 바뀌었으니 패널도 다시
  if (P.cur === chat) drawLog();
}

/** 답 속 고치기 블록(fix-N) → 그 날짜 N번 문장을 바꿈 (문장 ⋯ 메뉴의 수정과 같은 길: 단어 표시는 같은 단어를 따라감) */
async function fixSentence(k, n, btn) {
  const chat = P.cur, date = P.date, m = chat?.msgs[k];
  const f = m && fences(m.text)[n];
  const num = fixNo(f?.lang), p = num ? sentencePairs(f.lines)[0] : null;
  const day = C.getDay(), cur = day?.date === date ? day.sentences[num - 1] : null;
  if (!p || !cur || P.busy) return;
  btn.disabled = true;
  try { await C.editSentence(cur.id, { hi: p.hi, ...(p.ko ? { ko: p.ko } : {}) }); }
  catch { btn.disabled = false; return; }
  m.fixed = [...new Set([...(m.fixed || []), n])];
  persist(chat, date);
  C.toast(`${num}번 문장을 고쳤어요`);
  if (P.cur === chat) drawLog();
}

/** 날짜 화면을 그릴 때마다: 열려 있으면 그 날짜 대화로 (같은 날짜면 그대로 둠) */
export function syncAI() {
  const day = C.getDay();
  const show = !!day && isOpen();
  document.body.classList.toggle('ai-on', show);
  panel.hidden = !show;
  document.querySelectorAll('[data-act="ai"]').forEach((b) => b.classList.toggle('on', show));
  if (!show) return closeMenu();
  const n = day.sentences.length;
  if (P.date !== day.date) {
    P.busy?.abort();
    P.sel = null;
    P.count = n;
    closeMenu();
    drawSel();
    openDate(day.date);
  } else if (P.count !== n) { // 문장이 들어오거나 빠짐: 처음 화면·"이미 있어요" 표시가 달라짐
    P.count = n;
    if (!P.busy) drawLog();
  }
  drawHead();
  panel.querySelector('textarea').placeholder = n ? PH_STUDY : PH_MAKE;
}
/** 문장 ⋯ 메뉴 "ChatGPT에게 묻기": 패널을 열고 그 문장을 질문에 붙임 (비워 보내거나 '설명'을 누르면 바로 설명) */
export function askAboutSentence(sid) {
  const day = C.getDay();
  const k = day ? day.sentences.findIndex((s) => s.id === sid) : -1;
  if (k < 0) return;
  toggleAI(true);
  if (!ai.connected) return;
  P.sel = { kind: 'sent', label: `${k + 1}번 문장`, text: `선택한 문장: ${k + 1}번 문장` };
  drawSel();
  panel.querySelector('textarea').focus();
}
export function toggleAI(v = !isOpen()) {
  setOpen(v);
  syncAI();
  if (v && ai.connected) panel.querySelector('textarea').focus();
}

/** 문장에서 단어를 고르면 질문에 붙임. 패널을 누르다 선택이 풀린 건 무시, 붙여 둔 문장은 그대로 */
export function aiSelect(info) {
  if (!info && (Date.now() - P.pointerAt < 400 || P.sel?.kind === 'sent')) return;
  const day = C.getDay();
  const k = info ? day?.sentences.findIndex((s) => s.id === info.sid) : -1;
  if (!info || k < 0) { P.sel = null; return drawSel(); }
  const toks = wordsOf(day.sentences[k].hi);
  const words = info.idxs.map((i) => toks.find((t) => t.idx === i)?.text).filter(Boolean);
  P.sel = words.length ? { kind: 'word', label: words.join(' '), text: `선택한 단어: ${k + 1}번 문장의 ${words.join(', ')}` } : null;
  drawSel();
}
function drawSel() {
  const el = panel?.querySelector('.ai-sel');
  if (!el) return;
  el.hidden = !P.sel;
  el.querySelector('span').innerHTML = P.sel ? `<b>선택</b> ${esc(P.sel.label)}` : '';
}

function msgHTML(m, k, lastBot) {
  const busy = !!P.busy;
  if (m.role === 'user') {
    if (P.edit === k) {
      return `<div class="ai-m me editing" data-k="${k}"><div class="ai-edit"><textarea rows="2" spellcheck="false">${esc(m.text)}</textarea>
        <div class="ai-edit-b"><button class="btn" data-ai="editcancel">취소</button><button class="btn primary" data-ai="editsend">보내기</button></div></div></div>`;
    }
    return `<div class="ai-m me" data-k="${k}"><div class="ai-bub">${esc(m.text).replace(/\n/g, '<br>')}</div>${m.sel ? `<div class="ai-msel">${esc(m.sel)}</div>` : ''}
      <div class="ai-acts">${busy ? '' : `<button class="ai-a" data-ai="edit">${IC.edit}수정</button>`}<button class="ai-a" data-ai="copy">${IC.copy}복사</button></div></div>`;
  }
  if (m.role === 'error') {
    const act = C.labMode ? '' : m.code === 'login' ? `<button class="btn" data-ai="login">다시 로그인</button>` : m.code === 'limit' ? `<a class="btn" href="${esc(ai.usageUrl)}" target="_blank" rel="noopener">사용량 관리</a>` : '';
    return `<div class="ai-m err" data-k="${k}"><p>${esc(m.text)}</p><div class="ai-err-b">${m.code === 'login' ? '' : `<button class="btn" data-ai="retry">${IC.redo}다시 시도</button>`}${act}</div></div>`;
  }
  const hasSents = !!C.getDay()?.sentences.length;
  const acts = [
    `<button class="ai-a" data-ai="copy">${IC.copy}복사</button>`,
    lastBot && !busy ? `<button class="ai-a" data-ai="regen">${IC.redo}다시 생성</button>` : '',
    hasSents && !busy ? `<button class="ai-a" data-ai="tomemo-menu">${IC.memo}메모에 넣기</button>` : '',
    lastBot && hasSents && !busy ? `<button class="ai-a" data-ai="vocab">${IC.book}단어장에 넣기</button>` : '',
  ].join('');
  return `<div class="ai-m bot${lastBot ? ' last' : ''}" data-k="${k}"><div class="md">${botHTML(m)}</div>${m.stopped ? '<div class="ai-stopped">멈춤</div>' : ''}<div class="ai-acts">${acts}</div></div>`;
}
/** ChatGPT 답: 문장 블록은 카드 + "문장에 넣기", 고치기 블록은 카드 + "N번 문장 고치기" (끝났거나 이미 같으면 표시만) */
function botHTML(m) {
  return md(m.text, { block: (lang, lines, n) => (lang === 'sentences' ? sentCard(m, lines, n) : fixNo(lang) ? fixCard(m, lines, n, fixNo(lang)) : isMarkCode(lang, lines) ? codeCard(lines, n) : null) });
}
/** 표시 코드 블록: 코드 + "표시 코드 창에 넣기" (창에서 바뀌는 것을 보고 적용) */
function codeCard(lines, n) {
  return `<div class="ai-code"><pre><code>${esc(lines.join('\n'))}</code></pre>
    <div class="ai-sfoot"><button class="btn ai-add" data-ai="mark" data-b="${n}">✎ 표시 코드 창에 넣기</button></div></div>`;
}
function fixCard(m, lines, n, num) {
  const p = sentencePairs(lines)[0];
  if (!p) return null;
  const cur = (C.getDay()?.sentences || [])[num - 1];
  const fixed = m.fixed?.includes(n);
  const same = cur && normHi(cur.hi) === normHi(p.hi) && (!p.ko || cur.ko.trim() === p.ko.trim());
  const ask = cur && !fixed && !same;
  const hiP = (t) => `<p class="ai-shi" lang="${C.L.html}">${esc(t)}</p>`;
  return `<div class="ai-sents">
    ${ask ? `<div class="ai-sent ai-old"><span class="ai-sno">${num}번 지금</span>${hiP(cur.hi)}</div>` : ''}
    <div class="ai-sent">${ask ? '<span class="ai-sno">고친 문장</span>' : ''}${hiP(p.hi)}${p.ko ? `<p class="ai-sko">${esc(p.ko)}</p>` : ''}</div>
    <div class="ai-sfoot">${ask
      ? `<button class="btn ai-add" data-ai="fix" data-b="${n}">✎ ${num}번 문장 고치기</button>`
      : cur ? `<span class="ai-done">✓ ${fixed ? '고쳤어요' : '이미 이렇게 돼 있어요'}</span>` : `<span class="ai-miss">${num}번 문장이 없어요</span>`}</div>
  </div>`;
}
function sentCard(m, lines, n) {
  const pairs = sentencePairs(lines);
  if (!pairs.length) return null;
  const have = new Set((C.getDay()?.sentences || []).map((s) => normHi(s.hi)));
  const added = m.added?.includes(n), dup = pairs.every((p) => have.has(normHi(p.hi)));
  const label = `${dayLabel(P.date)} 문장에 넣기${pairs.length > 1 ? ` (${pairs.length}개)` : ''}`;
  return `<div class="ai-sents">
    ${pairs.map((p) => `<div class="ai-sent"><p class="ai-shi" lang="${C.L.html}">${esc(p.hi)}</p>${p.ko ? `<p class="ai-sko">${esc(p.ko)}</p>` : ''}</div>`).join('')}
    <div class="ai-sfoot">${added || dup
      ? `<span class="ai-done">✓ ${added ? '넣었어요' : '이미 문장에 있어요'}</span>`
      : `<button class="btn ai-add" data-ai="add" data-b="${n}">＋ ${label}</button>`}</div>
  </div>`;
}
function drawLog() {
  if (!panel) return;
  const log = panel.querySelector('.ai-log');
  const foot = panel.querySelector('.ai-foot');
  if (!ai.connected) {
    foot.hidden = true;
    if (C.labMode) {
      log.innerHTML = '<div class="ai-empty"><p>개발실에서는 실제 계정에 연결하지 않아요.</p><p>개발자 도구 → 오류 실험에서 모의 응답을 선택해 보세요.</p></div>';
      return drawDown();
    }
    log.innerHTML = `<div class="ai-empty">
      <p><b>ChatGPT에게 바로 물어보세요</b></p>
      <p>내 ChatGPT 요금제(Plus·Pro)로 로그인하면, 이 날짜의 문장과 표시를 알고 있는 ChatGPT와 이야기할 수 있어요.</p>
      <button class="btn gpt" data-ai="login">${GPT_MARK}ChatGPT로 계속하기</button>
      <p class="ai-note">질문할 때 그날 문장과 표시가 OpenAI로 보내져요.</p></div>`;
    return drawDown();
  }
  foot.hidden = false;
  if (P.loading) { log.innerHTML = ''; return drawDown(); }
  const msgs = P.cur?.msgs || [];
  const day = C.getDay();
  const n = day?.sentences.length || 0, when = dayLabel(P.date);
  const sugs = (list) => `<div class="ai-sugs">${list.map((s) => `<button class="ai-sug" data-ai="ask">${esc(s)}</button>`).join('')}</div>`;
  let lastBot = -1;
  msgs.forEach((m, i) => { if (m.role === 'assistant') lastBot = i; });
  if (msgs.slice(lastBot + 1).some((m) => m.role === 'user')) lastBot = -1; // 마지막 답 뒤에 답 못 받은 질문이 있으면 '다시 시도' 쪽으로
  log.innerHTML = msgs.length
    ? msgs.map((m, i) => msgHTML(m, i, i === lastBot)).join('')
    : n
      ? `<div class="ai-empty"><p><b>${when} 문장</b>을 알고 있어요.</p>
          <p>문장에서 단어를 고르고 물으면 그 단어에 대한 질문으로 이해해요.</p>
          ${sugs(n < 5 ? [...SUGGEST_STUDY.slice(0, 2), `오늘 문장과 이어지게 문장 ${5 - n}개 더 만들어 줘`] : SUGGEST_STUDY)}</div>`
      : `<div class="ai-empty"><p><b>${when} 공부할 문장을 같이 만들어요</b></p>
          <p>한국어 문장을 보내면 ${esc(C.L.name)}로 옮겨 드려요. 마음에 들면 버튼 하나로 ${when} 문장에 넣을 수 있어요.</p>
          ${sugs(SUGGEST_MAKE)}</div>`;
  if (P.edit < 0) log.scrollTop = log.scrollHeight;
  drawDown();
}
/** 위로 올려 읽는 중이면 '맨 아래로' */
function drawDown() {
  const log = panel.querySelector('.ai-log');
  panel.querySelector('.ai-down').hidden = log.scrollHeight - log.scrollTop - log.clientHeight < 160;
}

async function send(raw) {
  let text = String(raw || '').trim();
  if (P.busy || P.loading || !C.getDay() || !ai.connected) return;
  if (!text && P.sel) text = DEFAULT_Q[P.sel.kind];
  if (!text) return;
  const ta = panel.querySelector('textarea');
  ta.value = '';
  ta.style.height = 'auto';
  P.cur.msgs.push({ role: 'user', text, ...(P.sel ? { sel: P.sel.text } : {}) });
  P.sel = null;
  drawSel();
  return reply();
}
/** 마지막 답(또는 오류)을 지우고 같은 질문으로 다시 */
function regenerate() {
  if (P.busy || P.loading || !P.cur) return;
  const msgs = P.cur.msgs;
  while (msgs.length && msgs.at(-1).role !== 'user') msgs.pop();
  if (!msgs.length) return drawLog();
  return reply();
}
/** 질문 고치기: 그 질문부터 뒤는 지우고 고친 질문으로 다시 */
function editSend(k, raw) {
  const text = String(raw || '').trim();
  const old = P.cur?.msgs[k];
  if (P.busy || !old || old.role !== 'user' || !text) return;
  P.cur.msgs.splice(k, Infinity, { ...old, text });
  P.edit = -1;
  return reply();
}
/** 지금 대화의 마지막 질문에 답 받기 (답을 받는 동안 다른 날짜·대화로 가도 이 대화에 저장) */
async function reply() {
  const day = C.getDay();
  const chat = P.cur, date = P.date, msgs = chat.msgs;
  if (!day || msgs.at(-1)?.role !== 'user') return;
  const history = historyOf(msgs);
  const bot = { role: 'assistant', text: '' };
  msgs.push(bot);
  persist(chat, date);
  const ac = new AbortController();
  P.busy = ac;
  panel.classList.add('busy');
  drawLog();
  const log = panel.querySelector('.ai-log');
  const el = log.lastElementChild;
  el.classList.add('typing');
  let frame = 0;
  try {
    await streamChat({ instructions: dayInstructions(day, C.L), input: history }, (t) => {
      bot.text = t;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (P.cur !== chat || !el.isConnected) return;
        const near = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
        el.querySelector('.md').innerHTML = botHTML(bot);
        if (near) log.scrollTop = log.scrollHeight;
        drawDown();
      });
    }, ac.signal);
  } catch (e) {
    const i = msgs.indexOf(bot);
    if (e.code === 'abort') { if (bot.text) bot.stopped = true; else msgs.splice(i, 1); }
    else msgs.splice(i, 1, ...(bot.text ? [bot] : []), { role: 'error', code: e.code, text: e.message });
  } finally {
    cancelAnimationFrame(frame);
    if (P.busy === ac) P.busy = null;
    panel.classList.remove('busy');
  }
  persist(chat, date);
  if (P.cur === chat) drawLog();
}
