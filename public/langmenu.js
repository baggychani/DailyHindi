// 언어: 사이드바 맨 위 "힌디어 ▾" (워크스페이스 바꾸기처럼) · 설정의 언어 칸 · 처음 켤 때 고르기
// 화면에는 내 언어(사용자가 추가한 언어)만. 지원하는 언어 전체는 "언어 추가"를 눌렀을 때만 보임
// 앱이 하나라는 느낌: DailyHindi 같은 언어별 앱 이름은 화면 제목으로 쓰지 않음 (파일 이름용)
import { LANGS, langVars } from './lang.js';
import { esc } from './shared.js';
import { ask } from './dom.js';

const CHECK = '<svg class="lm-check" viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.4 3 3 6-6.4"/></svg>';
const CHEV = '<svg class="bchev" viewBox="0 0 16 16" aria-hidden="true"><path d="m5 6.5 3 3 3-3"/></svg>';
const PLUS = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3.2v9.6M3.2 8h9.6"/></svg>';
const BACK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.8 3.8 5.6 8l4.2 4.2"/></svg>';
const DOTS = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="3.5" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="12.5" cy="8" r="1.3"/></svg>';
const HIDE = 'M3 8h10'; // 목록에서 빼기 (빼기 기호)
const HISTORY = '<svg class="seg-ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.1 8a4.9 4.9 0 1 0 1.45-3.5"/><path d="M3 2.9v2.5h2.5"/><path d="M8 5.5v2.7l1.8 1.1"/></svg>'; // 이어서 열기

/** 국기 (3:2, 비율이 다른 국기는 flagBg로 위아래를 채움) */
export const flagHTML = (x) => `<span class="flag"><img src="${x.flag}" alt=""${x.flagBg ? ` class="fit" style="background:${x.flagBg}"` : ''} /></span>`;

/** 언어 고르기 줄: 국기 · 이름 · 그 언어로 쓴 이름. 처음 켤 때(sync.js 가림막)와 언어 추가가 같이 씀 */
export const langPickHTML = (list) => `<div class="lpick">${list.map((x) => `
  <button type="button" class="lp-item" data-pick="${x.id}">${flagHTML(x)}<b>${esc(x.name)}</b><span class="lp-nat" lang="${x.html}">${esc(x.native)}</span></button>`).join('')}</div>`;

let info = null; // GET /api/lang (내 언어·오늘 문장 수)
async function loadInfo() {
  try { const r = await fetch('/api/lang'); if (r.ok) info = await r.json(); } catch {}
  return info;
}

/** 언어 바꾸기 (처음 쓰는 언어면 내 언어에 추가됨) → 새로고침. hash: 바꾼 뒤 열 화면 (없으면 오늘) */
async function switchTo(id, hooks, hash = '') {
  const go = async () => {
    const r = await fetch('/api/lang', { method: 'POST', headers: { ...hooks.headers, 'content-type': 'application/json' }, body: JSON.stringify({ lang: id }) });
    if (!r.ok) throw new Error(await r.text());
  };
  await (hooks.beforeSwitch ? hooks.beforeSwitch(go) : go());
  // 언어는 이미 전환됐다. 이전 화면에서 hashchange로 새 날짜를 요청하지 않고 다시 연다.
  history.replaceState(history.state, '', location.pathname + location.search + hash);
  location.reload();
}
let saved = {}; // initLangMenu의 hooks (제목 옆 언어 메뉴에서 바꿀 때도 메모 저장을 먼저)

/** 오늘 이 언어에서 쓴 문장: 다 채우면 불꽃 점, 아니면 n/5, 없으면 비움 */
const todayHTML = (m, goal) => (!m?.today ? '' : m.today >= goal
  ? `<i class="lm-done" title="오늘 ${m.today}문장"></i>`
  : `<small class="lm-t" title="오늘 ${m.today}문장">${m.today}/${goal}</small>`);

/** hooks.beforeSwitch(task): 저장 대기 중인 메모를 먼저 보낸 뒤 task */
export function initLangMenu(L, hooks = {}) {
  saved = hooks;
  // 언어 색은 문서 전체에 (사이드바 아이콘 글자 등)
  document.documentElement.style.cssText += ';' + langVars(L);
  const old = document.querySelector('#side .brand');
  if (!old) return;
  const brand = document.createElement('button');
  brand.className = 'brand';
  brand.type = 'button';
  brand.title = '언어 바꾸기';
  brand.setAttribute('aria-haspopup', 'menu');
  brand.setAttribute('aria-expanded', 'false');
  brand.innerHTML = `<span class="logo">${esc(L.glyph)}</span><span class="bn">${esc(L.name)}</span>${CHEV}`;
  old.replaceWith(brand);
  loadInfo(); // 메뉴를 열 때 바로 그리게 미리

  let menu = null, view = 'mine';
  const close = () => {
    menu?.remove(); menu = null;
    brand.setAttribute('aria-expanded', 'false');
    removeEventListener('mousedown', outside, true);
    removeEventListener('keydown', onKey, true);
  };
  const outside = (e) => { if (!menu?.contains(e.target) && !brand.contains(e.target)) close(); };
  const onKey = (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    if (view === 'add') { view = 'mine'; draw(); } else close();
  };

  const draw = () => {
    if (!menu) return;
    const goal = info?.goal || 5;
    const mine = (info?.mine || [{ id: L.id }]).filter((m) => LANGS[m.id]);
    const rest = Object.values(LANGS).filter((x) => !mine.some((m) => m.id === x.id));
    if (view === 'add' && rest.length) {
      menu.innerHTML = `<button class="lm-item lm-back" data-back>${BACK}<span>언어 추가</span></button>${langPickHTML(rest)}`;
      return;
    }
    view = 'mine';
    menu.innerHTML = mine.map((m) => {
      const x = LANGS[m.id], on = x.id === L.id;
      return `<button class="lm-item ${on ? 'on' : ''}" role="menuitemradio" aria-checked="${on}" data-lang="${x.id}" style="${langVars(x)}">
        <span class="logo">${esc(x.glyph)}</span><span class="lm-n">${esc(x.name)}</span>${todayHTML(m, goal)}<span class="lm-ck">${on ? CHECK : ''}</span>
      </button>`;
    }).join('') + (rest.length ? `<div class="lm-sep"></div><button class="lm-item lm-add" data-add>${PLUS}<span>언어 추가</span></button>` : '');
  };

  const open = () => {
    view = 'mine';
    menu = document.createElement('div');
    menu.className = 'langmenu';
    menu.setAttribute('role', 'menu');
    brand.after(menu);
    brand.setAttribute('aria-expanded', 'true');
    addEventListener('mousedown', outside, true);
    addEventListener('keydown', onKey, true);
    draw();
    loadInfo().then(draw); // 오늘 문장 수를 새로
    menu.addEventListener('click', async (e) => {
      if (e.target.closest('[data-add]')) { view = 'add'; draw(); return; }
      if (e.target.closest('[data-back]')) { view = 'mine'; draw(); return; }
      const b = e.target.closest('[data-lang], [data-pick]');
      if (!b) return;
      const id = b.dataset.lang || b.dataset.pick;
      if (id === L.id) return close();
      menu.querySelectorAll('button').forEach((x) => (x.disabled = true));
      b.classList.add('busy');
      try { await switchTo(id, hooks); } catch { close(); }
    });
  };

  brand.addEventListener('click', () => (menu ? close() : open()));
}

// ───────────────────────── 설정: 언어 칸
// 내 언어 줄(국기 · 이름 · 문장 수 · ⋯ 목록에서 빼기) + 둘 이상이면 시작 언어
export function langSettingsHTML(data, L) {
  const mine = (data?.mine || [{ id: L.id, total: 0 }]).filter((m) => LANGS[m.id]);
  const start = data?.start || 'last';
  const rows = mine.map((m) => {
    const x = LANGS[m.id];
    return `<div class="lg-row" data-id="${x.id}">
      ${flagHTML(x)}
      <span class="lg-n"><b>${esc(x.name)}</b><span lang="${x.html}">${esc(x.native)}</span></span>
      <span class="lg-c">${m.total ? `${m.total}문장` : ''}</span>
      ${x.id === L.id ? '<span class="lg-mb"></span>' : `<span class="lg-more"><button type="button" class="btn ghost lg-mb" data-lg-more aria-label="더 보기" aria-expanded="false">${DOTS}</button></span>`}
    </div>`;
  }).join('');
  // 버튼마다 그림 하나 (이어서 열기는 시계, 언어는 국기). 국기 이모지는 Windows에서 글자(IN·ES)로 보여서 그림 파일로
  const seg = (v, icon, label) => `<button data-start="${v}" class="${v === start ? 'on' : ''}" aria-pressed="${v === start}">${icon}${esc(label)}</button>`;
  return `<section class="set" id="set-lang">
    <h2>언어</h2>
    <div class="lg-list">${rows}</div>
    ${mine.length > 1 ? `<h3 class="set-h3">시작 언어</h3>
      <div class="seg seg-start" style="grid-template-columns:repeat(${mine.length + 1},1fr)">${seg('last', HISTORY, '이어서 열기')}${mine.map((m) => seg(m.id, flagHTML(LANGS[m.id]), LANGS[m.id].name)).join('')}</div>` : ''}
  </section>`;
}

/** ctx: { api, toast, L } */
export function bindLangSettings(root, ctx) {
  const sec = root.querySelector('#set-lang');
  if (!sec) return;
  // ⋯ 메뉴는 문장 메뉴(.smenu)와 같은 부품. 열림은 aria-expanded로 (문장 메뉴의 mousedown 닫기가 먼저 지워도 다시 누르면 닫힘)
  const closeMenus = () => {
    sec.querySelectorAll('.lg-menu').forEach((m) => m.remove());
    sec.querySelectorAll('[data-lg-more]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  };
  sec.addEventListener('click', async (e) => {
    const more = e.target.closest('[data-lg-more]');
    if (more) {
      const was = more.getAttribute('aria-expanded') === 'true';
      closeMenus();
      if (was) return;
      more.setAttribute('aria-expanded', 'true');
      more.insertAdjacentHTML('afterend', `<div class="smenu lg-menu"><button data-lg-hide><svg class="mi" viewBox="0 0 16 16" aria-hidden="true"><path d="${HIDE}"/></svg>목록에서 빼기</button></div>`);
      return;
    }
    if (e.target.closest('[data-lg-hide]')) {
      const id = e.target.closest('.lg-row').dataset.id;
      closeMenus();
      if (!(await ask(`${LANGS[id].name}를 목록에서 뺄까요?`, { sub: '기록은 그대로 남아요.', ok: '빼기' }))) return;
      try {
        info = await ctx.api('POST', '/api/lang/remove', { lang: id });
        sec.outerHTML = langSettingsHTML(info, ctx.L);
        bindLangSettings(root, ctx);
        ctx.toast(`${esc(LANGS[id].name)}를 목록에서 뺐어요`);
      } catch {}
      return;
    }
    const b = e.target.closest('[data-start]');
    if (!b || b.classList.contains('on')) return;
    try {
      const r = await ctx.api('POST', '/api/lang/start', { start: b.dataset.start });
      sec.querySelectorAll('[data-start]').forEach((x) => { const on = x.dataset.start === r.start; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
    } catch {}
  });
  const off = (e) => {
    if (!sec.isConnected) { removeEventListener('mousedown', off, true); removeEventListener('keydown', off, true); return; }
    if (e.type === 'keydown' ? e.key === 'Escape' : !e.target.closest('.lg-more')) closeMenus();
  };
  addEventListener('mousedown', off, true);
  addEventListener('keydown', off, true);
}

// ───────────────────────── 화면 제목 옆 언어 (TTS 파일 · 단어장)
// 국기·이름을 제목보다 작고 옅게. 내 언어가 둘 이상이면 ⌄ → 내 언어마다 그 화면의 개수 → 고르면 그 언어의 같은 화면으로
/** mine: [{ id, n }] (n: 그 언어에서 이 화면의 개수, 0·null이면 안 보임) */
export function titleLangHTML(L, mine) {
  const inner = `${flagHTML(L)}<span>${esc(L.name)}</span>`;
  if ((mine || []).filter((m) => LANGS[m.id]).length < 2) return `<span class="tl-lang"><span class="tl-btn">${inner}</span></span>`;
  return `<span class="tl-lang"><button type="button" class="tl-btn" aria-haspopup="menu" aria-expanded="false" title="다른 언어로">${inner}${CHEV}</button></span>`;
}
/** root 안의 제목 언어에 메뉴 달기. opt: { L, mine, hash: 바꾼 뒤 열 화면, beforeSwitch() } */
export function bindTitleLang(root, { L, mine, hash, beforeSwitch }) {
  const btn = root.querySelector('.tl-lang button.tl-btn');
  if (!btn) return;
  let menu = null;
  const close = (focus) => {
    if (!menu) return;
    menu.remove();
    menu = null;
    btn.setAttribute('aria-expanded', 'false');
    removeEventListener('mousedown', outside, true);
    removeEventListener('keydown', onKey, true);
    if (focus && btn.isConnected) btn.focus();
  };
  const outside = (e) => { if (!menu?.contains(e.target) && !btn.contains(e.target)) close(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(true); } };
  btn.addEventListener('click', () => {
    if (menu) return close(true);
    menu = document.createElement('div');
    menu.className = 'smenu tl-menu';
    menu.setAttribute('role', 'menu');
    menu.innerHTML = mine.filter((m) => LANGS[m.id]).map((m) => {
      const x = LANGS[m.id], on = x.id === L.id;
      return `<button type="button" class="${on ? 'on' : ''}" data-lang="${x.id}" role="menuitemradio" aria-checked="${on}">
        ${flagHTML(x)}<span class="tl-n">${esc(x.name)}</span>${m.n ? `<small>${m.n}개</small>` : ''}<span class="tl-ck">${on ? CHECK : ''}</span></button>`;
    }).join('');
    btn.after(menu);
    btn.setAttribute('aria-expanded', 'true');
    addEventListener('mousedown', outside, true);
    addEventListener('keydown', onKey, true);
    (menu.querySelector('.on') || menu.querySelector('button'))?.focus();
    menu.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-lang]');
      if (!b) return;
      if (b.dataset.lang === L.id) return close(true);
      menu.querySelectorAll('button').forEach((x) => (x.disabled = true));
      b.classList.add('busy');
      beforeSwitch?.();
      try { await switchTo(b.dataset.lang, saved, hash); } catch { close(true); }
    });
  });
}
