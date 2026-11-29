// 사이드바 맨 위 앱 이름(DailyHindi)을 누르면 언어 목록 → 고르면 그 언어 기록으로 바꾸고 새로고침
import { LANGS, langVars } from './lang.js';
import { BOOT_START } from './boot.js';
import { esc } from './shared.js';

const CHECK = '<svg class="lm-check" viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.4 3 3 6-6.4"/></svg>';
const CHEV = '<svg class="bchev" viewBox="0 0 16 16" aria-hidden="true"><path d="m5 6.5 3 3 3-3"/></svg>';

/** hooks.beforeSwitch(task): 저장 대기 중인 메모를 먼저 보낸 뒤 task */
export function initLangMenu(L, hooks = {}) {
  // 언어 색은 문서 전체에 (사이드바 이름, 사용법 아래 제작자 표기 등)
  document.documentElement.style.cssText += ';' + langVars(L);
  const old = document.querySelector('#side .brand');
  if (!old) return;
  const brand = document.createElement('button');
  brand.className = 'brand';
  brand.type = 'button';
  brand.title = '언어 바꾸기';
  brand.setAttribute('aria-haspopup', 'menu');
  brand.setAttribute('aria-expanded', 'false');
  brand.innerHTML = `<span class="logo">${esc(L.glyph)}</span><span class="bn">Daily<i>${esc(L.appIt)}</i></span>${CHEV}`;
  old.replaceWith(brand);

  let menu = null;
  let start = BOOT_START; // 'last' 또는 언어 id
  const close = () => {
    menu?.remove(); menu = null;
    brand.setAttribute('aria-expanded', 'false');
    removeEventListener('mousedown', outside, true);
    removeEventListener('keydown', onKey, true);
  };
  const outside = (e) => { if (!menu?.contains(e.target) && !brand.contains(e.target)) close(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };

  const open = () => {
    menu = document.createElement('div');
    menu.className = 'langmenu';
    menu.setAttribute('role', 'menu');
    menu.innerHTML = Object.values(LANGS).map((x) => `
      <button class="lm-item ${x.id === L.id ? 'on' : ''}" role="menuitemradio" aria-checked="${x.id === L.id}" data-lang="${x.id}" style="${langVars(x)}">
        <span class="logo">${esc(x.glyph)}</span>
        <span class="lm-n">Daily<i>${esc(x.appIt)}</i></span>
        <small>${esc(x.name)}</small>
        ${x.id === L.id ? CHECK : ''}
      </button>`).join('') + `
      <div class="lm-sep"></div>
      <label class="lm-start"><span>시작 언어</span>
        <select>${[['last', '마지막으로 쓴 언어'], ...Object.values(LANGS).map((x) => [x.id, x.app])].map(([v, t]) => `<option value="${v}" ${v === start ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
    brand.after(menu);
    menu.querySelector('.lm-start select').addEventListener('change', async (e) => {
      const v = e.target.value;
      try {
        const r = await fetch('/api/lang/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ start: v }) });
        if (r.ok) start = (await r.json()).start;
      } catch {}
      e.target.value = start;
    });
    brand.setAttribute('aria-expanded', 'true');
    addEventListener('mousedown', outside, true);
    addEventListener('keydown', onKey, true);
    menu.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-lang]');
      if (!b) return;
      if (b.dataset.lang === L.id) return close();
      menu.querySelectorAll('button').forEach((x) => (x.disabled = true));
      b.classList.add('busy');
      const go = async () => {
        const r = await fetch('/api/lang', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lang: b.dataset.lang }) });
        if (!r.ok) throw new Error(await r.text());
      };
      try {
        await (hooks.beforeSwitch ? hooks.beforeSwitch(go) : go());
        location.hash = '';
        location.reload();
      } catch { close(); }
    });
  };

  brand.addEventListener('click', () => (menu ? close() : open()));
}
