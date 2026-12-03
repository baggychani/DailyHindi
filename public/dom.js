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
