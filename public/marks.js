// 펜 표시 그리기 — 앱 화면과 PDF가 함께 씀
//
// 형광펜 · 밑줄 · 동그라미는 글자 뒤(아래 층), 취소선만 글자 위(위 층)
// 모두 단어 상자(.wt) 위치로 그리고, 줄이 바뀌면 줄마다 따로 그림
// 형광펜 끝은 살짝 비스듬, 밑줄은 곧은 선, 동그라미는 끝이 겹치게 한 바퀴 조금 더

const NS = 'http://www.w3.org/2000/svg';
const ORDER = { hl: 0, ul: 1, circle: 2, strike: 3 };

function el(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  parent?.appendChild(e);
  return e;
}
const f = (n) => n.toFixed(1);

/** 손으로 그린 동그라미: 가로로 긴 구간은 네모에 가까운 둥근 모양(슈퍼타원), 시작·끝이 살짝 엇갈림 */
function loop(l, t, r, b) {
  const cx = (l + r) / 2, cy = (t + b) / 2 + 0.5;
  const rx = (r - l) / 2 + 8, ry = (b - t) / 2 + 1.5;
  const n = Math.min(4, Math.max(2.2, 2 + ((r - l) / (b - t) - 1) * 0.5)); // 길수록 네모에 가깝게
  const start = 3.75, sweep = Math.PI * 2 + 0.28, N = 72;
  let d = '';
  for (let j = 0; j <= N; j++) {
    const th = start + (sweep * j) / N;
    const c = Math.cos(th), s = Math.sin(th);
    const grow = 1 + 0.035 * (j / N) + 0.01 * Math.sin(th * 2 + 1); // 끝이 살짝만 겹치고, 흔들림은 아주 조금
    const x = cx + rx * grow * Math.sign(c) * Math.abs(c) ** (2 / n);
    const y = cy + ry * grow * Math.sign(s) * Math.abs(s) ** (2 / n);
    d += `${j ? 'L' : 'M'}${f(x)} ${f(y)}`;
  }
  return d;
}

/** 단어 글자 상자 (화면 확대·PDF 미리보기 축소를 되돌린 CSS 픽셀, .hi 기준) */
function rectFn(hi) {
  const box = hi.getBoundingClientRect();
  const W = parseFloat(getComputedStyle(hi).width) || box.width;
  const k = box.width / W || 1;
  const rect = (i) => {
    const wt = hi.querySelector(`.w[data-i="${i}"] > .wt`);
    if (!wt) return null;
    const r = wt.getBoundingClientRect();
    return { l: (r.left - box.left) / k, r: (r.right - box.left) / k, t: (r.top - box.top) / k, b: (r.bottom - box.top) / k };
  };
  return { W, rect };
}

// ───────────────────────── 끊어 읽기 ( / , // )
// breaks: [{ after, level }] — after번 단어 뒤에 빗금. level 2는 두 줄(//)

/** 빗금이 들어갈 자리만큼 단어 뒤를 벌림 (줄 간격·화살표를 재기 전에 불러야 함) */
export function applyBreakSpace(hi, breaks = []) {
  hi.querySelectorAll('.w.brk1, .w.brk2').forEach((w) => w.classList.remove('brk1', 'brk2'));
  for (const b of breaks) hi.querySelector(`.w[data-i="${b.after}"]`)?.classList.add(`brk${b.level === 2 ? 2 : 1}`);
}

/** after번 단어와 다음 단어 사이 x (다음 단어가 다음 줄이면 이 단어 바로 뒤) */
function gapX(rect, after) {
  const a = rect(after), b = rect(after + 1);
  if (!a) return null;
  const same = b && Math.abs(a.t - b.t) < 6;
  return { x: same ? (a.r + b.l) / 2 : a.r + 5, a };
}

/** 단어 사이 빗금 그리기 (글자 위 층) */
function drawBreaks(hi, layer, rect, breaks) {
  for (const b of breaks) {
    const g = gapX(rect, b.after);
    if (!g) continue;
    const h = g.a.b - g.a.t, y1 = g.a.t + h * 0.2, y2 = g.a.b - h * 0.14, dx = (y2 - y1) * 0.26;
    const xs = b.level === 2 ? [g.x - 2.6, g.x + 2.6] : [g.x];
    for (const x of xs) el('path', { class: 'mk-brk', d: `M${f(x + dx / 2)} ${f(y1)}L${f(x - dx / 2)} ${f(y2)}` }, layer);
  }
}

/**
 * 앱 화면 전용: 단어 사이마다 보이지 않는 클릭 자리 (마우스를 올리면 흐린 빗금, 누르면 / → // → 없음)
 */
export function drawGaps(hi, breaks = []) {
  hi.querySelector(':scope > .gap-layer')?.remove();
  const n = hi.querySelectorAll('.w[data-i]').length;
  if (n < 2) return;
  const { rect } = rectFn(hi);
  const lv = new Map(breaks.map((b) => [b.after, b.level]));
  const layer = document.createElement('div');
  layer.className = 'gap-layer';
  for (let i = 0; i < n - 1; i++) {
    const g = gapX(rect, i);
    if (!g) continue;
    const d = document.createElement('div');
    d.className = 'gap';
    d.dataset.after = i;
    d.dataset.level = lv.get(i) || 0;
    Object.assign(d.style, { left: `${f(g.x - 5)}px`, top: `${f(g.a.t)}px`, height: `${f(g.a.b - g.a.t)}px` });
    layer.appendChild(d);
  }
  hi.appendChild(layer);
}

/**
 * hi: 힌디어 문장 요소(.hi), marks: [{kind, color, a, b}], breaks: 끊어 읽기 [{after, level}]
 */
export function drawMarks(hi, marks = [], breaks = []) {
  hi.querySelectorAll(':scope > svg.mk-layer').forEach((e) => e.remove());
  hi.querySelectorAll('.w.mk-struck').forEach((w) => w.classList.remove('mk-struck'));
  if (!marks.length && !breaks.length) return;

  const { W, rect } = rectFn(hi);
  /** 구간 a..b → 줄마다 하나씩 사각형 */
  const segments = (a, b) => {
    const out = [];
    for (let i = a; i <= b; i++) {
      const q = rect(i);
      if (!q) continue;
      const s = out[out.length - 1];
      if (s && Math.abs(s.t - q.t) < 6) { s.l = Math.min(s.l, q.l); s.r = Math.max(s.r, q.r); s.b = Math.max(s.b, q.b); }
      else out.push({ ...q });
    }
    return out;
  };

  const layer = (cls) => el('svg', { class: `mk-layer ${cls}`, width: W, height: 1, 'aria-hidden': 'true' });
  const under = layer('mk-under'), over = layer('mk-over');
  hi.insertBefore(under, hi.firstChild); // 연결 화살표보다 아래
  hi.appendChild(over);

  for (const m of [...marks].sort((x, y) => ORDER[x.kind] - ORDER[y.kind])) {
    for (const s of segments(m.a, m.b)) {
      const h = s.b - s.t;
      if (m.kind === 'hl') {
        // 형광펜: 글자 몸통을 덮는 띠, 양 끝은 살짝 비스듬
        const y1 = s.t + h * 0.18, y2 = s.b - h * 0.1, x1 = s.l - 3, x2 = s.r + 3;
        el('path', { class: `mk-hl mk-hl-${m.color || 'y'}`, d: `M${f(x1 + 2)} ${f(y1)}L${f(x2)} ${f(y1 + 0.6)}L${f(x2 - 2)} ${f(y2)}L${f(x1)} ${f(y2 - 0.6)}Z` }, under);
      } else if (m.kind === 'ul') {
        // 밑줄: 단어 상자 바닥(뜻 바로 위)에 곧은 선
        const y = s.b - 1;
        el('path', { class: 'mk-ul', d: `M${f(s.l - 1)} ${f(y)}L${f(s.r + 1)} ${f(y)}` }, under);
      } else if (m.kind === 'circle') {
        el('path', { class: 'mk-circle', d: loop(s.l, s.t, s.r, s.b) }, under);
      } else if (m.kind === 'strike') {
        const y = s.t + h * 0.56;
        el('path', { class: 'mk-st', d: `M${f(s.l - 2)} ${f(y + 0.4)}L${f(s.r + 2)} ${f(y - 0.6)}` }, over);
      }
    }
    if (m.kind === 'strike') for (let i = m.a; i <= m.b; i++) hi.querySelector(`.w[data-i="${i}"]`)?.classList.add('mk-struck');
  }
  drawBreaks(hi, over, rect, breaks);
}

/**
 * 여러 단어를 한 덩어리로 강조하는 띠 (선택 · 칩/화살표에 마우스 올렸을 때).
 * 단어마다 상자를 칠하면 단어 사이가 끊겨 보이므로, 이어진 단어는 줄마다 띠 하나로 그린다.
 * 글자와 펜 표시보다 아래 층. kind: 'sel' | 'hov'
 */
export function drawBand(hi, idxs, kind) {
  if (!hi) return;
  hi.querySelector(`:scope > svg.bd-${kind}`)?.remove();
  if (!idxs?.length) return;
  const box = hi.getBoundingClientRect();
  const W = parseFloat(getComputedStyle(hi).width) || box.width;
  const k = box.width / W || 1;
  const svg = el('svg', { class: `band-layer bd-${kind}`, width: W, height: 1, 'aria-hidden': 'true' });
  const sorted = [...new Set(idxs)].sort((a, b) => a - b);
  let seg = null, prev = null;
  const flush = () => { if (seg) el('rect', { x: f(seg.l), y: f(seg.t), width: f(seg.r - seg.l), height: f(seg.b - seg.t), rx: 5, ry: 5 }, svg); };
  for (const i of sorted) {
    const w = hi.querySelector(`.w[data-i="${i}"]`); // .w = 성별 배지 + 글자 (좌우 3px 여백 포함)
    if (!w) continue;
    const r = w.getBoundingClientRect();
    const q = { l: (r.left - box.left) / k, r: (r.right - box.left) / k, t: (r.top - box.top) / k, b: (r.bottom - box.top) / k };
    if (seg && prev === i - 1 && Math.abs(seg.t - q.t) < 6) { seg.r = Math.max(seg.r, q.r); seg.b = Math.max(seg.b, q.b); }
    else { flush(); seg = q; }
    prev = i;
  }
  flush();
  hi.insertBefore(svg, hi.firstChild); // 형광펜·밑줄·동그라미보다 아래
}

/** 선택한 단어들에 이 표시가 이미 다 있는지 (도구 막대 버튼 켜짐 표시 · 다시 누르면 지우기) */
export function hasMark(marks = [], idxs = [], kind, color) {
  if (!idxs.length) return false;
  if (kind === 'circle') {
    const a = Math.min(...idxs), b = Math.max(...idxs);
    return b - a + 1 === new Set(idxs).size && marks.some((m) => m.kind === 'circle' && m.a === a && m.b === b);
  }
  return idxs.every((i) => marks.some((m) => m.kind === kind && (color == null || m.color === color) && m.a <= i && i <= m.b));
}
