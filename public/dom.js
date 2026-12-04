// 화면 공용 도구 (브라우저 전용 — 서버는 shared.js만 씀)

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

/** 마지막 호출 뒤 ms 동안 조용하면 한 번 실행. flush: 바로 실행, cancel: 취소 */
export function debounce(fn, ms) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.flush = (...a) => { clearTimeout(t); fn(...a); };
  d.cancel = () => clearTimeout(t);
  return d;
}

const NS = 'http://www.w3.org/2000/svg';
/** SVG 요소 만들기 (속성 넣고 parent가 있으면 붙임) */
export function svgEl(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  parent?.appendChild(e);
  return e;
}

/**
 * 앱 안 확인 창 (브라우저 confirm 대신 — 주소가 찍힌 창이 뜨지 않게). 확인이면 true
 * sub: 아래 작은 글(줄바꿈 그대로), ok: 확인 버튼 글자, danger: 지우기처럼 되돌리기 어려운 일
 */
export function ask(text, { sub = '', ok = '확인', danger = false, focusCancel = false } = {}) {
  return new Promise((done) => {
    const back = document.activeElement;
    const wrap = document.createElement('div');
    wrap.className = 'overlay';
    wrap.innerHTML = `<div class="modal ask" role="alertdialog" aria-modal="true">
      <p class="ask-t"></p><p class="ask-s"></p>
      <div class="ask-row"><button class="btn ${danger ? 'danger' : 'primary'}" data-yes></button><button class="btn ghost" data-no>취소</button></div>
    </div>`;
    $('.ask-t', wrap).textContent = text;
    $('.ask-s', wrap).textContent = sub;
    $('.ask-s', wrap).hidden = !sub;
    $('[data-yes]', wrap).textContent = ok;
    const end = (v) => {
      wrap.remove();
      removeEventListener('keydown', key, true);
      back?.focus?.();
      done(v);
    };
    const key = (e) => {
      if (e.key !== 'Escape' && e.key !== 'Enter') return;
      e.preventDefault();
      e.stopPropagation();
      end(e.key === 'Enter' && document.activeElement !== $('[data-no]', wrap));
    };
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap || e.target.closest('[data-no]')) end(false);
      else if (e.target.closest('[data-yes]')) end(true);
    });
    addEventListener('keydown', key, true);
    document.body.appendChild(wrap);
    $(focusCancel ? '[data-no]' : '[data-yes]', wrap).focus();
  });
}
