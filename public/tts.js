// 소리 재생 (화면 쪽). 서버 tts.mjs가 만든 MP3를 받아 재생하거나, 공급자가 browser면 브라우저 음성으로 바로 읽음
// - 한 번에 하나만 소리 남: 새로 읽으면 하던 것은 멈춤
// - 받은 소리는 이 창에서 다시 씀 (최근 MEM_MAX개). 서버도 파일로 보관하므로 창을 새로 열어도 다시 만들지 않음
// - 미리 받기(prefetch): 문장 목록을 열 때 소리를 미리 받아 두면 누르자마자 재생 (보관된 것만 쓰려면 서버 보관함이 채워져 있어야 함)
//
// 쓰는 법
//   import { loadTTS, speak, stopSpeak, ttsState } from './tts.js';
//   await loadTTS(langId);           // 설정 읽기 (설정 화면에서 바꾸면 다시 부름)
//   speak('मुझे चाय पसंद है', { lang: 'hi', onState: (s) => … })  // s: 'loading' | 'playing' | 'idle' | 'error'
//   stopSpeak();
//   playFile('/api/audio/12/f', { key: 's12f', onState, info })   // 만들어 둔 소리 파일 재생 (같은 key 다시 → 정지)
//   info: 무엇을 읽는지 { sid, date, n, text, from } → nowPlaying()으로 꺼냄, onNow(fn)는 재생 상태가 바뀔 때마다 부름

const MEM_MAX = 80;
let cfg = null;      // 서버 상태 { provider, rate, lang: { id, locale }, azure: {…} }
const mem = new Map(); // 열쇠 → blob 주소 (오래된 것부터 지움)
let audio = null, cur = null; // 지금 재생 중 { key, onState, info, state }
const subs = new Set();

export const ttsState = () => cfg;
/** 지금 소리가 나는 것의 info (재생 중이 아니거나 info가 없으면 null) */
export const nowPlaying = () => (cur?.state === 'playing' && cur.info) || null;
export const onNow = (fn) => subs.add(fn);

/** 일괄 생성 대상은 설정에서 고른 음성 자리로 판단. */
export function needsVoiceFile(sentence, voice) {
  const file = sentence.audio?.[voice];
  return !!voice && !!sentence.hi.trim() && (!file || file.changed);
}

export async function loadTTS(lang) {
  const r = await fetch(`/api/tts${lang ? `?lang=${encodeURIComponent(lang)}` : ''}`);
  if (!r.ok) throw new Error(await r.text());
  cfg = await r.json();
  return cfg;
}

const memKey = (text, lang, provider, voice = 'f') => `${provider}\0${voice}\0${lang}\0${text}`;
function remember(k, url) {
  mem.set(k, url);
  while (mem.size > MEM_MAX) {
    const [old, u] = mem.entries().next().value;
    mem.delete(old);
    URL.revokeObjectURL(u);
  }
}

/** 서버에서 MP3 받기 → blob 주소 (이 창에 보관) */
async function fetchAudio(text, lang, provider, signal, voice = 'f') {
  const k = memKey(text, lang, provider, voice);
  if (mem.has(k)) { const u = mem.get(k); mem.delete(k); mem.set(k, u); return u; } // 최근 쓴 것으로
  const r = await fetch('/api/tts/speak', {
    method: 'POST', headers: { 'content-type': 'application/json' }, signal,
    body: JSON.stringify({ text, lang, provider, voice }),
  });
  if (!r.ok) throw new Error((await r.text()) || '소리를 받지 못했어요.');
  const url = URL.createObjectURL(await r.blob());
  remember(k, url);
  return url;
}

function setState(s, err) {
  if (cur) cur.state = s;
  cur?.onState?.(s, err);
  subs.forEach((f) => f());
}

export function stopSpeak() {
  if (audio) { audio.pause(); audio.removeAttribute('src'); audio = null; }
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  cur?.ac?.abort();
  setState('idle');
  cur = null;
}

/** 브라우저 음성: 이 언어 음성이 있으면 그것, 없으면 브라우저가 고름 */
function speakBrowser(text, locale, rate) {
  return new Promise((resolve, reject) => {
    if (!('speechSynthesis' in window)) return reject(new Error('이 브라우저는 읽어 주기를 지원하지 않아요.'));
    const u = new SpeechSynthesisUtterance(text);
    u.lang = locale;
    u.rate = Math.max(0.5, 1 + rate / 100);
    const lang = locale.split('-')[0];
    const v = speechSynthesis.getVoices().filter((x) => x.lang.replace('_', '-').startsWith(lang))
      .sort((a, b) => (b.lang === locale) - (a.lang === locale) || /natural|online|google/i.test(b.name) - /natural|online|google/i.test(a.name))[0];
    if (v) u.voice = v;
    u.onend = () => resolve();
    u.onerror = (e) => (e.error === 'canceled' || e.error === 'interrupted' ? resolve() : reject(new Error('읽지 못했어요.')));
    speechSynthesis.speak(u);
  });
}

/**
 * 읽기. 같은 글자를 읽는 중에 다시 부르면 멈춤 (버튼 한 번 더 누르면 정지).
 * opts: { lang, provider(설정 대신), voice('f'|'m'), onState(s, err), info }
 */
/** 소리 파일 주소 재생. 같은 key를 재생 중에 다시 부르면 멈춤 */
export async function playFile(url, { key = url, onState, info } = {}) {
  if (cur?.key === key) { stopSpeak(); return; }
  stopSpeak();
  const me = (cur = { key, onState, info });
  try {
    await playUrl(url, me);
    if (cur === me) { setState('idle'); cur = null; }
  } catch (e) {
    if (cur !== me) return;
    setState('error', e);
    cur = null;
    throw e;
  }
}
async function playUrl(url, me) {
  audio = new Audio(url);
  const a = audio;
  setState('playing');
  await new Promise((resolve, reject) => {
    a.onended = resolve;
    a.onerror = () => (cur === me ? reject(new Error('소리를 재생하지 못했어요.')) : resolve());
    a.play().catch((e) => (cur === me ? reject(e) : resolve()));
  });
}

export async function speak(rawText, opts = {}) {
  const text = String(rawText ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return;
  if (!cfg) await loadTTS(opts.lang);
  const provider = opts.provider || cfg.provider;
  // 개발실: 이 컴퓨터 안에서만 도는 브라우저 음성은 허용 (요금·바깥 전송 없음)
  if (cfg.lab && provider !== 'browser') throw new Error('개발실에서는 브라우저 음성만 써요.');
  const lang = opts.lang || cfg.lang.id;
  const key = memKey(text, lang, provider, opts.voice);
  if (cur?.key === key) { stopSpeak(); return; }
  stopSpeak();
  const me = (cur = { key, onState: opts.onState, info: opts.info, ac: new AbortController() });
  try {
    if (provider === 'browser') {
      setState('playing');
      await speakBrowser(text, cfg.lang.locale, cfg.rate);
    } else {
      setState('loading');
      const url = await fetchAudio(text, lang, provider, me.ac.signal, opts.voice);
      if (cur !== me) return;
      await playUrl(url, me);
    }
    if (cur === me) { setState('idle'); cur = null; }
  } catch (e) {
    if (cur !== me || e.name === 'AbortError') return;
    setState('error', e);
    cur = null;
    throw e;
  }
}

/** 미리 받아 두기 (재생 안 함). 서버가 바쁘면 조용히 건너뜀 */
export async function prefetch(texts, opts = {}) {
  if (!cfg) await loadTTS(opts.lang);
  if (cfg.lab) return;
  const provider = opts.provider || cfg.provider;
  if (provider === 'browser') return;
  for (const t of texts) {
    const text = String(t ?? '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    try { await fetchAudio(text, opts.lang || cfg.lang.id, provider); } catch { return; }
  }
}
