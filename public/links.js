// 연결 화살표 그리기 — 앱 화면과 PDF가 함께 씀
//
// - 같은 줄: 단어 위로 둥글게 솟는 아치. 거리가 멀수록 조금 더 높고, 겹치면 바깥 것이 한 층 위
// - 다른 줄: 출발 단어에서 살짝 솟아 글자 줄을 가로질러 도착 단어까지 한 번에 내려가는 곡선
// - 화살촉은 선이 실제로 들어오는 방향으로, 출발 쪽에는 작은 점
// - 선은 글자 뒤에 깔림(CSS z-index) → 줄을 가로질러도 글자를 가리지 않음
// - 아치가 들어갈 만큼 "그 줄 위만" 넓힘: 그 줄 단어들에 margin-top
//   (inline-block의 위 여백은 줄 상자를 위로만 키우고 줄바꿈은 안 바꿈. 문단 전체 line-height는 그대로)

const NS = 'http://www.w3.org/2000/svg';
const GAP = 3;          // 단어 윗변과 선 끝 사이
const RISE = 18;        // 줄을 넘는 곡선이 출발·도착 단어 위로 솟는 높이
const LABEL_PAD = 10;   // 라벨이 있으면 위로 더 필요한 공간
const HEAD = 7;         // 화살촉 길이

/** 같은 줄 아치 꼭대기 높이: 층(겹침)과 거리에 따라 */
const arcHeight = (lv, dx) => 13 + Math.min(lv, 5) * 10 + Math.min(Math.abs(dx) * 0.05, 10);

function el(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  parent?.appendChild(e);
  return e;
}

/** (x,y)에 (dx,dy) 방향으로 들어오는 열린 화살촉 */
function headPath(x, y, dx, dy) {
  const L = Math.hypot(dx, dy) || 1;
  const bx = -dx / L, by = -dy / L, a = 0.48;
  const rot = (t) => [bx * Math.cos(t) - by * Math.sin(t), bx * Math.sin(t) + by * Math.cos(t)];
  const [ax, ay] = rot(a), [cx, cy] = rot(-a);
  return `M${x + ax * HEAD} ${y + ay * HEAD}L${x} ${y}L${x + cx * HEAD} ${y + cy * HEAD}`;
}

const bez = (p, t) => {
  const u = 1 - t;
  return [0, 1].map((k) => u * u * u * p[0][k] + 3 * u * u * t * p[1][k] + 3 * u * t * t * p[2][k] + t * t * t * p[3][k]);
};

/**
 * hi: 힌디어 문장 요소(.hi), links: [{id, a:[idx], b:[idx], dir, label}]
 * opt.preview: {a, b} 끌기 중 미리보기 / opt.selected: 강조할 id / opt.fresh: 방금 만든 id
 * opt.fixLk: 줄 간격을 바꾸지 않음(끌기 중 글자가 움직이지 않게) / opt.base: 원래 있는 여유 공간(px)
 */
export function drawLinks(hi, links = [], opt = {}) {
  hi.querySelector(':scope > svg.lk-layer')?.remove();
  const list = [...links];
  if (opt.preview) list.push({ id: 'pv', a: opt.preview.a, b: opt.preview.b, dir: 'fwd', label: '', pv: true });
  if (!list.length) {
    if (!opt.fixLk) setLineSpace(hi, new Map(), null);
    return;
  }

  // 1) 단어 위치 (화면 확대·PDF 미리보기 축소를 되돌린 실제 CSS 픽셀)
  const measure = () => {
    const box = hi.getBoundingClientRect();
    const W = parseFloat(getComputedStyle(hi).width) || box.width;
    const k = box.width / W || 1;
    const words = new Map();
    for (const w of hi.querySelectorAll('.w[data-i] > .wt')) {
      const r = w.getBoundingClientRect();
      words.set(Number(w.parentElement.dataset.i), { l: (r.left - box.left) / k, r: (r.right - box.left) / k, t: (r.top - box.top) / k });
    }
    const tops = [...new Set([...words.values()].map((b) => Math.round(b.t)))].sort((x, y) => x - y);
    const lines = [];
    for (const t of tops) if (!lines.length || t - lines[lines.length - 1] > 6) lines.push(t);
    const lineOf = (t) => lines.findIndex((L, i) => t >= L - 6 && (i === lines.length - 1 || t < lines[i + 1] - 6));
    for (const b of words.values()) b.line = lineOf(b.t);
    return { W, words, lineOf };
  };

  const endpoint = (m, idxs) => {
    const boxes = idxs.map((i) => m.words.get(i)).filter(Boolean);
    if (!boxes.length) return null;
    const line = m.lineOf(boxes[0].t);
    const same = boxes.filter((b) => m.lineOf(b.t) === line);
    const xl = Math.min(...same.map((b) => b.l)), xr = Math.max(...same.map((b) => b.r));
    return { key: idxs.join(','), line, x: (xl + xr) / 2, y: Math.min(...same.map((b) => b.t)) - GAP, xl, xr, multi: same.length > 1 };
  };

  // 2) 끝점 정리 · 층 나누기
  const build = (m) => {
    const items = [];
    for (const l of list) {
      const A = endpoint(m, l.a), B = endpoint(m, l.b);
      if (A && B) items.push({ l, A, B, cross: A.line !== B.line, xa: A.x, xb: B.x });
    }
    // 같은 단어에 끝이 여러 개면 상대편 위치 순서대로 옆으로 벌림 (선끼리 꼬이지 않게)
    const ends = new Map();
    const add = (it, side) => {
      const e = it[side], k = `${e.key}@${e.line}`;
      if (!ends.has(k)) ends.set(k, []);
      ends.get(k).push({ it, side, other: side === 'A' ? it.B.x + it.B.line * 1e4 : it.A.x + it.A.line * 1e4 });
    };
    items.forEach((it) => { add(it, 'A'); add(it, 'B'); });
    for (const g of ends.values()) {
      if (g.length < 2) continue;
      const e = g[0].it[g[0].side];
      g.sort((u, v) => u.other - v.other);
      const half = Math.max(0, (e.xr - e.xl) / 2 - 4);
      g.forEach((u, i) => {
        const off = Math.max(-half, Math.min(half, (i - (g.length - 1) / 2) * 7));
        u.it[u.side === 'A' ? 'xa' : 'xb'] = e.x + off;
      });
    }
    // 같은 줄 아치: 짧은 것부터, 겹치는 것보다 한 층 위
    const byLine = new Map();
    for (const it of items) if (!it.cross) {
      it.lo = Math.min(it.xa, it.xb); it.hi = Math.max(it.xa, it.xb);
      if (!byLine.has(it.A.line)) byLine.set(it.A.line, []);
      byLine.get(it.A.line).push(it);
    }
    for (const arr of byLine.values()) {
      arr.sort((u, v) => (u.hi - u.lo) - (v.hi - v.lo));
      const placed = [];
      for (const it of arr) {
        it.lv = placed.filter((q) => it.lo < q.hi - 3 && q.lo < it.hi - 3).reduce((mx, q) => Math.max(mx, q.lv + 1), 0);
        placed.push(it);
      }
    }
    // 줄마다 위로 필요한 공간: 같은 줄 아치는 그 줄, 줄 넘기는 위쪽 끝이 있는 줄(곡선이 솟는 곳)
    const need = new Map();
    const want = (line, h) => need.set(line, Math.max(need.get(line) || 0, h));
    for (const it of items) {
      const pad = it.l.label ? LABEL_PAD : 0;
      if (it.cross) want(Math.min(it.A.line, it.B.line), RISE + pad);
      else want(it.A.line, arcHeight(it.lv, it.xb - it.xa) + pad);
    }
    return { items, need };
  };

  let m = measure();
  let { items, need } = build(m);

  // 3) 필요한 줄만 위로 넓히기 → 넓어지면 세로 위치만 다시 잼 (가로·줄바꿈은 그대로)
  if (!opt.fixLk && setLineSpace(hi, need, m, opt.base ?? 13)) {
    m = measure();
    ({ items } = build(m));
  }

  // 4) 그리기
  const svg = el('svg', { class: 'lk-layer', width: m.W, height: 1, 'aria-hidden': 'true' });
  hi.appendChild(svg);
  const labels = [];
  for (const it of items) {
    const { l, A, B } = it;
    const p0 = [it.xa, A.y], p3 = [it.xb, B.y];
    let c1, c2;
    if (!it.cross) {
      // 둥근 아치: 조절점을 안쪽으로 당겨서 끝이 비스듬히 들어오게
      const dx = p3[0] - p0[0], s = Math.sign(dx) || 1;
      const k = Math.min(Math.abs(dx) * 0.22, 34);
      const top = Math.min(p0[1], p3[1]) - arcHeight(it.lv, dx) / 0.75;
      c1 = [p0[0] + s * k, top];
      c2 = [p3[0] - s * k, top];
    } else {
      // 줄 넘기: 출발 단어 위로 살짝 솟았다가 글자 줄을 가로질러 도착 단어 위에서 내려앉음
      const s = Math.sign(p3[0] - p0[0]) || 1;
      const k = Math.min(Math.abs(p3[0] - p0[0]) * 0.25, 40) + 8;
      c1 = [p0[0] + s * k, p0[1] - RISE / 0.75];
      c2 = [p3[0] - s * k, p3[1] - RISE / 0.75];
    }
    const P = [p0, c1, c2, p3];
    const d = `M${p0[0]} ${p0[1]}C${c1[0]} ${c1[1]} ${c2[0]} ${c2[1]} ${p3[0]} ${p3[1]}`;

    const g = el('g', { class: `lk${l.pv ? ' pv' : ''}${opt.selected === l.id ? ' on' : ''}${opt.fresh === l.id ? ' new' : ''}`, 'data-id': l.id }, svg);
    el('path', { class: 'lk-hit', d }, g);
    el('path', { class: 'lk-line', d, ...(opt.fresh === l.id ? { pathLength: 1 } : {}) }, g);
    for (const e of [A, B]) {
      if (e.multi) el('path', { class: 'lk-br', d: `M${e.xl + 1} ${e.y + 3}L${e.xl + 1} ${e.y}L${e.xr - 1} ${e.y}L${e.xr - 1} ${e.y + 3}` }, g);
    }
    // 화살촉: 선이 들어오는 방향 그대로 / 출발 쪽은 작은 점
    const headAt = (end) => end === 'B'
      ? el('path', { class: 'lk-head', d: headPath(p3[0], p3[1], p3[0] - c2[0], p3[1] - c2[1]) }, g)
      : el('path', { class: 'lk-head', d: headPath(p0[0], p0[1], p0[0] - c1[0], p0[1] - c1[1]) }, g);
    const dotAt = (pt) => el('circle', { class: 'lk-dot', cx: pt[0], cy: pt[1], r: 2.1 }, g);
    if (l.dir === 'fwd') { headAt('B'); dotAt(p0); }
    else if (l.dir === 'back') { headAt('A'); dotAt(p3); }
    else if (l.dir === 'both') { headAt('A'); headAt('B'); }

    if (l.label) {
      // 라벨: 같은 줄이면 꼭대기, 줄 넘기면 곡선의 가장 높은 곳 (글자 줄 위가 아닌 빈 곳)
      let best = bez(P, 0.5);
      if (it.cross) for (let t = 0; t <= 1; t += 0.05) { const q = bez(P, t); if (q[1] < best[1]) best = q; }
      labels.push({ g, text: l.label, x: best[0], y: best[1] });
    }
  }
  for (const L of labels) {
    const bg = el('rect', { class: 'lk-lbg', rx: 4, ry: 4 }, L.g);
    const t = el('text', { class: 'lk-lt', x: L.x, y: L.y, 'text-anchor': 'middle', 'dominant-baseline': 'central' }, L.g);
    t.textContent = L.text;
    const b = t.getBBox();
    Object.entries({ x: b.x - 5, y: b.y - 1, width: b.width + 10, height: b.height + 2 }).forEach(([k, v]) => bg.setAttribute(k, v));
  }
}

/**
 * 줄별 위 여백. 단어(.w, inline-block)의 margin-top이 줄 상자 위쪽을 넘어서는 만큼만 그 줄이 위로 커진다.
 * 넘어서기 전까지의 여유 D = (문단 line-height − 단어 line-height) / 2 이므로 margin = D + 늘릴 만큼.
 * 바뀐 게 있으면 true.
 */
function setLineSpace(hi, need, m, base) {
  const ws = [...hi.querySelectorAll('.w[data-i]')];
  let D = 0;
  if (ws.length && m) D = (parseFloat(getComputedStyle(hi).lineHeight) - parseFloat(getComputedStyle(ws[0]).lineHeight)) / 2;
  let changed = false;
  for (const w of ws) {
    const line = m?.words.get(Number(w.dataset.i))?.line;
    const extra = line == null ? 0 : Math.max(0, Math.ceil((need.get(line) || 0) + 2 - base));
    const v = extra ? `${(D + extra).toFixed(1)}px` : '';
    if (w.style.marginTop !== v) { w.style.marginTop = v; changed = true; }
  }
  return changed;
}

/** 화살표 양 끝 단어 idx 모음 (마우스 올렸을 때 강조용) */
export const linkWords = (l) => [...l.a, ...l.b];
