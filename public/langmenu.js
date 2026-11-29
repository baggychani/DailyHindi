// 사이드바 맨 위 앱 이름(DailyHindi)을 누르면 언어 목록 → 고르면 그 언어 기록으로 바꾸고 새로고침
import { LANGS } from './lang.js';
import { esc } from './shared.js';

const CHECK = '<svg class="lm-check" viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.4 3 3 6-6.4"/></svg>';
const CHEV = '<svg class="bchev" viewBox="0 0 16 16" aria-hidden="true"><path d="m5 6.5 3 3 3-3"/></svg>';

/** hooks.beforeSwitch(task): 저장 대기 중인 메모를 먼저 보낸 뒤 task */
export function initLangMenu(L, hooks = {}) {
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
  const close = () => {
    menu?.remove(); menu = null;
    brand.setAttribute('aria-expanded', 'false');
    removeEventListener('mousedown', outside, true);
    removeEventListener('keydown', onKey, true);
  };
  const outside = (e) => { if (!menu?.contains(e.target) && !brand.contains(e.target)) close(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };

  const open = async () => {
    menu = document.createElement('div');
    menu.className = 'langmenu';
    menu.setAttribute('role', 'menu');
    let has = {};
    try { has = Object.fromEntries((await (await fetch('/api/lang')).json()).langs.map((x) => [x.id, x.has])); } catch {}
    if (!menu) return; // 기다리는 사이 닫음
    menu.innerHTML = Object.values(LANGS).map((x) => `
      <button class="lm-item ${x.id === L.id ? 'on' : ''}" role="menuitemradio" aria-checked="${x.id === L.id}" data-lang="${x.id}">
        <span class="logo">${esc(x.glyph)}</span>
        <span class="lm-t"><span class="lm-n">Daily<i>${esc(x.appIt)}</i></span><small>${esc(x.name)}${x.id !== L.id && has[x.id] === false ? ' · 새로 시작' : ''}</small></span>
        ${x.id === L.id ? CHECK : ''}
      </button>`).join('');
    brand.after(menu);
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
