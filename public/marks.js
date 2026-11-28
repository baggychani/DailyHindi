// 펜 표시 그리기 — 앱 화면과 PDF가 함께 씀
//
// 형광펜 · 밑줄 · 동그라미는 글자 뒤(아래 층), 취소선만 글자 위(위 층)
// 모두 단어 상자(.wt) 위치로 그리고, 줄이 바뀌면 줄마다 따로 그림
// 형광펜 끝은 살짝 비스듬, 밑줄은 곧은 선, 동그라미는 끝이 겹치게 한 바퀴 조금 더

const NS = 'http://www.w3.org/2000/svg';
const ORDER = { hl: 0, ul: 1, circle: 2, strike: 3, clause: 4 };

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
  const px = (r) => ({ l: (r.left - box.left) / k, r: (r.right - box.left) / k, t: (r.top - box.top) / k, b: (r.bottom - box.top) / k });
  const rect = (i) => {
    const wt = hi.querySelector(`.w[data-i="${i}"] > .wt`);
    return wt ? px(wt.getBoundingClientRect()) : null;
  };
  return { W, rect, px };
}

// ───────────────────────── 단어 뜻 폭 맞추기
// 뜻(·태그)이 단어보다 넓으면 그만큼 단어 양옆을 벌려 옆 뜻과 안 겹치게 함 (줄바꿈이 바뀔 수 있음).
// 너무 길면 단어 길이에 맞춘 최대 폭에서 … 로 자름. 빗금 간격보다 먼저 불러야 함
export function fitGloss(hi) {
  const wts = [...hi.querySelectorAll('.w[data-i] > .wt')];
  for (const wt of wts) {
    wt.style.margin = '';
    for (const p of wt.querySelectorAll(':scope > .gl > .gt, :scope > .gl > .tgs')) p.style.maxWidth = '';
  }
  const plan = [];
  for (const wt of wts) {
    const gl = wt.querySelector(':scope > .gl');
    if (!gl) continue;
    const w = wt.offsetWidth, cap = Math.min(150, Math.max(64, w * 1.6));
    const parts = [...gl.querySelectorAll(':scope > .gt, :scope > .tgs')];
    const gw = Math.max(0, ...parts.map((p) => Math.min(cap, p.scrollWidth)));
    // 메모 점이 있으면 점 자리(약 7px)를 양쪽에 똑같이 잡음 → 뜻은 가운데 그대로, 점은 옆 뜻을 안 가림
    const nd = gl.querySelector(':scope > .gt + .nd') ? 14 : 0;
    plan.push({ wt, cap, parts, side: (gw + nd - w) / 2 - 2 });
  }
  for (const { wt, cap, parts, side } of plan) {
    for (const p of parts) if (p.scrollWidth > cap) p.style.maxWidth = `${cap}px`;
    if (side > 0) wt.style.margin = `0 ${side.toFixed(1)}px`;
  }
}

// ───────────────────────── 끊어 읽기 ( / )
// breaks: [{ after }] — after번 단어 뒤에 빗금
//
// 철칙: 빗금 때문에 줄바꿈이 바뀌면 안 됨.
// 그래서 단어 사이를 margin으로 벌리지 않고, 줄바꿈이 끝난 뒤 같은 줄의 뒷단어들만
// position: relative 로 오른쪽으로 옮김 (자리 차지 없음). 줄 끝 여백이 모자라면 덜 벌림.

/**
 * 빗금 자리만큼 같은 줄 뒷단어를 옮김 (화살표·펜·구 뜻을 그리기 전에 불러야 함)
 * hover: 마우스를 오래 올린 단어 사이 (빗금이 있는 것처럼 벌림)
 * motion: 애니메이션 중인 빗금 자리와 벌어진 비율(0~1)
 * marks: 절 괄호 [ ] 자리도 같은 방식으로 벌림 (여는 괄호는 첫 단어 앞, 닫는 괄호는 끝 단어 뒤. 빗금과 겹치면 더 벌림)
 */
export function applyBreakSpace(hi, breaks = [], hover = null, motion = null, marks = []) {
  const items = [...hi.querySelectorAll(':scope > .w, :scope > .p')];
  for (const e of items) e.style.left = '';
  const cut = new Map(breaks.map((b) => [b.after, 1]));
  if (hover != null) cut.set(hover, 1);
  if (motion) cut.set(motion.after, motion.amount);
  for (const m of marks) if (m.kind === 'clause') for (const k of [m.a - 1, m.b]) cut.set(k, (cut.get(k) || 0) + 1);
  if (!cut.size) return;
  const { W, px } = rectFn(hi);
  const bw = parseFloat(getComputedStyle(hi).getPropertyValue('--brk-w')) || 8;
  // 줄 나누기: 앞 요소보다 왼쪽에서 시작하면 새 줄
  const lines = [];
  let line = null, prevL = -Infinity;
  for (const e of items) {
    const q = px(e.getBoundingClientRect());
    if (!line || q.l < prevL - 1) lines.push((line = []));
    line.push({ e, r: q.r, i: e.classList.contains('w') ? Number(e.dataset.i) : null });
    prevL = q.l;
  }
  for (const ln of lines) {
    const has = new Set(ln.map((x) => x.i).filter((i) => i != null));
    const cs = [...cut].filter(([a]) => has.has(a + 1) && (a === -1 || has.has(a)));
    const total = cs.reduce((sum, [, amount]) => sum + amount, 0);
    if (!total) continue;
    const right = Math.max(...ln.map((x) => x.r));
    const per = Math.min(bw, Math.max(0, W - right - 1) / total);
    let cur = null; // 지금까지 나온 마지막 단어 (뒤에 붙은 문장부호는 그 단어와 같이 움직임)
    for (const x of ln) {
      if (x.i != null) cur = x.i;
      const n = cur == null ? 0 : cs.reduce((sum, [a, amount]) => sum + (a < cur ? amount : 0), 0);
      if (n) x.e.style.left = `${f(n * per)}px`;
    }
  }
}

/** after번 단어와 다음 단어 사이: l(앞 단어·붙은 문장부호 끝) ~ r(다음 단어 시작). 다음 단어가 다음 줄이면 이 단어 바로 뒤 */
function gapOf(hi, rect, px, after) {
  const a = rect(after), b = rect(after + 1);
  if (!a) return null;
  let l = a.r;
  for (let n = hi.querySelector(`.w[data-i="${after}"]`)?.nextElementSibling; n && !n.classList.contains('w'); n = n.nextElementSibling) {
    if (!n.classList.contains('p')) continue;
    const q = px(n.getBoundingClientRect());
    if (Math.abs(q.b - a.b) < 12) l = Math.max(l, q.r);
  }
  const badge = hi.querySelector(`.w[data-i="${after + 1}"] > .g`);
  const bl = b && (badge ? Math.min(b.l, px(badge.getBoundingClientRect()).l) : b.l);
  const same = b && Math.abs(a.t - b.t) < 6 && bl > l;
  return same ? { l, r: bl, x: (l + bl) / 2, a } : { l, r: l + 10, x: l + 5, a };
}

/** 절 괄호 [ ]: 여는 괄호는 첫 단어(성별 배지 포함) 앞, 닫는 괄호는 끝 단어(붙은 문장부호 포함) 뒤. 줄이 바뀌어도 양 끝에만 */
function drawClauses(hi, layer, rect, px, marks) {
  for (const m of marks) {
    if (m.kind !== 'clause') continue;
    const a = rect(m.a), b = gapOf(hi, rect, px, m.b);
    if (!a || !b) continue;
    const badge = hi.querySelector(`.w[data-i="${m.a}"] > .g`);
    const xl = (badge ? Math.min(a.l, px(badge.getBoundingClientRect()).l) : a.l) - 3, xr = b.l + 3;
    const br = (q, x, dir) => {
      const h = q.b - q.t, y1 = q.t + h * 0.06, y2 = q.b + h * 0.02, w = 3.2 * dir;
      return `M${f(x + w)} ${f(y1)}L${f(x)} ${f(y1)}L${f(x)} ${f(y2)}L${f(x + w)} ${f(y2)}`;
    };
    el('path', { class: 'mk-cl', d: br(a, xl, 1) + br(b.a, xr, -1) }, layer);
  }
}

/** 단어 사이 빗금 그리기 (글자 위 층) */
function drawBreaks(hi, layer, rect, px, breaks) {
  for (const b of breaks) {
    const g = gapOf(hi, rect, px, b.after);
    if (!g) continue;
    const h = g.a.b - g.a.t, y1 = g.a.t + h * 0.2, y2 = g.a.b - h * 0.14, dx = (y2 - y1) * 0.26;
    el('path', { class: 'mk-brk', d: `M${f(g.x + dx / 2)} ${f(y1)}L${f(g.x - dx / 2)} ${f(y2)}` }, layer);
  }
}

/**
 * 앱 화면 전용: 단어 사이마다 보이지 않는 클릭 자리 (마우스를 올리면 흐린 빗금, 누르면 / ↔ 없음).
 * 넓이는 단어 글자 사이 그대로. 오래 머물러야 .armed가 붙어 누를 수 있음 (app.js)
 * 마우스를 올린 자리가 다시 그려져도 사라지지 않게 있는 요소를 고쳐 씀
 */
export function drawGaps(hi, breaks = []) {
  const n = hi.querySelectorAll('.w[data-i]').length;
  let layer = hi.querySelector(':scope > .gap-layer');
  if (n < 2) { layer?.remove(); return; }
  if (!layer) {
    layer = document.createElement('div');
    layer.className = 'gap-layer';
    hi.appendChild(layer);
  }
  while (layer.children.length > n - 1) layer.lastChild.remove();
  while (layer.children.length < n - 1) layer.appendChild(Object.assign(document.createElement('div'), { className: 'gap' }));
  const { rect, px } = rectFn(hi);
  const on = new Set(breaks.map((b) => b.after));
  for (let i = 0; i < n - 1; i++) {
    const d = layer.children[i], g = gapOf(hi, rect, px, i);
    d.hidden = !g;
    if (!g) continue;
    d.dataset.after = i;
    d.dataset.level = on.has(i) ? 1 : 0;
    const w = Math.max(6, g.r - g.l);
    Object.assign(d.style, { left: `${f(g.x - w / 2)}px`, width: `${f(w)}px`, top: `${f(g.a.t)}px`, height: `${f(g.a.b - g.a.t)}px` });
  }
}

/**
 * hi: 힌디어 문장 요소(.hi), marks: [{kind, color, a, b}], breaks: 끊어 읽기 [{after}]
 */
export function drawMarks(hi, marks = [], breaks = []) {
  hi.querySelectorAll(':scope > svg.mk-layer').forEach((e) => e.remove());
  hi.querySelectorAll('.w.mk-struck').forEach((w) => w.classList.remove('mk-struck'));
  if (!marks.length && !breaks.length) return;

  const { W, rect, px } = rectFn(hi);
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
  drawBreaks(hi, over, rect, px, breaks);
  drawClauses(hi, over, rect, px, marks);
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
  if (kind === 'circle' || kind === 'clause') {
    const a = Math.min(...idxs), b = Math.max(...idxs);
    return b - a + 1 === new Set(idxs).size && marks.some((m) => m.kind === kind && m.a === a && m.b === b);
  }
  return idxs.every((i) => marks.some((m) => m.kind === kind && (color == null || m.color === color) && m.a <= i && i <= m.b));
}
