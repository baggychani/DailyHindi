// 연결 화살표 그리기 — 앱 화면과 PDF가 함께 씀
//
// 모양
// - 같은 줄: 두 단어 위로 둥글게 솟는 아치. 겹치면 바깥 것이 한 층 위
// - 아래 줄로: 출발 단어 "아래"(뜻 밑)에서 나와 줄 사이 빈 공간을 지나 도착 단어 "위"로 내려앉음
//   위 줄로: 반대로 출발 단어 위에서 나와 도착 단어 아래로 들어감
//   → 위로 솟았다가 글자를 뚫고 내려가는 갈고리 모양이 없음
// - 화살촉 방향은 끝부분 실제 곡선(마지막 몇 px)을 따라감. 출발 쪽에는 작은 점
// - 선은 글자 뒤에 깔림(CSS z-index)
// - 필요한 줄 사이만 넓힘: 그 줄 단어들에 margin-top
//   (inline-block의 위 여백은 줄 상자를 위로만 키우고 줄바꿈은 안 바꿈. 문단 전체 line-height는 그대로)

const NS = 'http://www.w3.org/2000/svg';
const GAP = 3;          // 단어(또는 뜻) 가장자리와 선 끝 사이
const CHANNEL = 22;     // 줄을 넘는 곡선이 지나가는 줄 사이 공간
const LANE = 10;        // 줄 넘는 곡선이 도착 단어 앞에서 가로로 지나는 높이 (도착점에서 떨어진 거리)
const LABEL_PAD = 10;   // 라벨이 있으면 더 필요한 공간
const HEAD = 7.5;       // 화살촉 길이

/** 같은 줄 아치 높이: 층(겹침)과 거리에 따라 */
const arcHeight = (lv, dx) => 12 + Math.min(lv, 5) * 10 + Math.min(Math.abs(dx) * 0.04, 8);

function el(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  parent?.appendChild(e);
  return e;
}

const bez = (P, t) => {
  const u = 1 - t;
  return [0, 1].map((k) => u * u * u * P[0][k] + 3 * u * u * t * P[1][k] + 3 * u * t * t * P[2][k] + t * t * t * P[3][k]);
};

/** 끝점에서 곡선을 따라 HEAD만큼 들어간 점 → 화살촉이 실제로 보이는 선과 같은 방향이 되게 */
function backPoint(P, atEnd) {
  const tip = atEnd ? P[3] : P[0];
  for (let i = 1; i <= 100; i++) {
    const t = atEnd ? 1 - i / 100 : i / 100;
    const q = bez(P, t);
    if (Math.hypot(q[0] - tip[0], q[1] - tip[1]) >= HEAD) return q;
  }
  return atEnd ? P[2] : P[1];
}

/** tip에 from 쪽에서 들어오는 열린 화살촉 */
function headPath(tip, from) {
  const dx = tip[0] - from[0], dy = tip[1] - from[1];
  const L = Math.hypot(dx, dy) || 1;
  const bx = -dx / L, by = -dy / L, a = 0.46;
  const rot = (t) => [bx * Math.cos(t) - by * Math.sin(t), bx * Math.sin(t) + by * Math.cos(t)];
  const [ax, ay] = rot(a), [cx, cy] = rot(-a);
  return `M${tip[0] + ax * HEAD} ${tip[1] + ay * HEAD}L${tip[0]} ${tip[1]}L${tip[0] + cx * HEAD} ${tip[1] + cy * HEAD}`;
}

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

  // 1) 단어 위치 (화면 확대·PDF 미리보기 축소를 되돌린 실제 CSS 픽셀). 뜻이 있으면 뜻 아래까지
  const measure = () => {
    const box = hi.getBoundingClientRect();
    const W = parseFloat(getComputedStyle(hi).width) || box.width;
    const k = box.width / W || 1;
    const X = (v) => (v - box.left) / k, Y = (v) => (v - box.top) / k;
    const words = new Map();
    for (const w of hi.querySelectorAll('.w[data-i] > .wt')) {
      const r = w.getBoundingClientRect();
      const gl = w.querySelector(':scope > .gl')?.getBoundingClientRect();
      words.set(Number(w.parentElement.dataset.i), { l: X(r.left), r: X(r.right), t: Y(r.top), b: Y(Math.max(r.bottom, gl ? gl.bottom : 0)) });
    }
    const tops = [...new Set([...words.values()].map((b) => Math.round(b.t)))].sort((x, y) => x - y);
    const lines = [];
    for (const t of tops) if (!lines.length || t - lines[lines.length - 1] > 6) lines.push(t);
    const lineOf = (t) => lines.findIndex((L, i) => t >= L - 6 && (i === lines.length - 1 || t < lines[i + 1] - 6));
    for (const b of words.values()) b.line = lineOf(b.t);
    return { W, words };
  };

  /** 끝점: side = 'top'(단어 위) | 'bottom'(뜻 아래) */
  const endpoint = (m, idxs, side) => {
    const boxes = idxs.map((i) => m.words.get(i)).filter(Boolean);
    if (!boxes.length) return null;
    const line = boxes[0].line;
    const same = boxes.filter((b) => b.line === line);
    const xl = Math.min(...same.map((b) => b.l)), xr = Math.max(...same.map((b) => b.r));
    const y = side === 'top' ? Math.min(...same.map((b) => b.t)) - GAP : Math.max(...same.map((b) => b.b)) + GAP;
    return { key: `${idxs.join(',')}${side}`, line, side, x: (xl + xr) / 2, y, xl, xr, multi: same.length > 1 };
  };

  // 2) 끝점 정리 · 층 나누기 · 줄마다 필요한 공간
  const build = (m) => {
    const items = [];
    for (const l of list) {
      const la = m.words.get(l.a[0])?.line, lb = m.words.get(l.b[0])?.line;
      if (la == null || lb == null) continue;
      const kind = la === lb ? 'arc' : la < lb ? 'down' : 'up';
      const A = endpoint(m, l.a, kind === 'down' ? 'bottom' : 'top');
      const B = endpoint(m, l.b, kind === 'up' ? 'bottom' : 'top');
      if (A && B) items.push({ l, A, B, kind, xa: A.x, xb: B.x });
    }
    // 같은 단어·같은 쪽에 끝이 여러 개면 상대편 위치 순서대로 옆으로 벌림 (선끼리 꼬이지 않게)
    const ends = new Map();
    const add = (it, s) => {
      const e = it[s], k = `${e.key}@${e.line}`;
      if (!ends.has(k)) ends.set(k, []);
      const o = s === 'A' ? it.B : it.A;
      ends.get(k).push({ it, s, other: o.x + o.line * 1e4 });
    };
    items.forEach((it) => { add(it, 'A'); add(it, 'B'); });
    for (const g of ends.values()) {
      if (g.length < 2) continue;
      const e = g[0].it[g[0].s];
      g.sort((u, v) => u.other - v.other);
      const half = Math.max(0, (e.xr - e.xl) / 2 - 3);
      g.forEach((u, i) => {
        const off = Math.max(-half, Math.min(half, (i - (g.length - 1) / 2) * 9));
        u.it[u.s === 'A' ? 'xa' : 'xb'] = e.x + off;
      });
    }
    // 같은 줄 아치: 짧은 것부터, 겹치는 것보다 한 층 위
    const byLine = new Map();
    for (const it of items) if (it.kind === 'arc') {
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
    // need: line → 그 줄 "위" 줄 사이에 필요한 높이
    const need = new Map();
    const want = (line, h) => need.set(line, Math.max(need.get(line) || 0, h));
    for (const it of items) {
      const pad = it.l.label ? LABEL_PAD : 0;
      if (it.kind === 'arc') want(it.A.line, arcHeight(it.lv, it.xb - it.xa) + pad);
      else if (it.kind === 'down') want(it.B.line, CHANNEL + pad);     // 도착 줄 바로 위 줄 사이
      else want(it.B.line + 1, CHANNEL + pad);                         // 도착 줄 바로 아래 줄 사이
    }
    return { items, need };
  };

  let m = measure();
  let { items, need } = build(m);

  // 3) 필요한 줄 사이만 넓히기 → 넓어지면 세로 위치만 다시 잼 (가로·줄바꿈은 그대로)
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
    const dx = p3[0] - p0[0], s = Math.sign(dx) || 1;
    let c1, c2;
    if (it.kind === 'arc') {
      // 둥근 아치: 조절점을 안쪽으로 당겨서 양 끝이 비스듬히 오르내리게
      const k = Math.min(Math.max(Math.abs(dx) * 0.3, 6), 40);
      const top = Math.min(p0[1], p3[1]) - arcHeight(it.lv, dx) / 0.75;
      c1 = [p0[0] + s * k, top];
      c2 = [p3[0] - s * k, top];
    } else {
      // 줄 넘기: 출발점에서 세로로 나와, 도착 단어 바로 앞 줄 사이(lane)를 지나, 세로로 내려앉음
      const dir = it.kind === 'down' ? 1 : -1;
      const lane = p3[1] - dir * Math.min(LANE, Math.abs(p3[1] - p0[1]) / 2);
      // 거의 수직으로 여러 줄을 넘으면 직선이 글자를 긋는 것처럼 보이므로 옆으로 살짝 휘게
      const bow = Math.abs(dx) < 36 && Math.abs(B.line - A.line) > 1 ? (p0[0] > m.W - 60 ? -26 : 26) : 0;
      c1 = [p0[0] + bow, lane];
      c2 = [p3[0] + bow, lane];
    }
    const P = [p0, c1, c2, p3];
    const d = `M${p0[0]} ${p0[1]}C${c1[0]} ${c1[1]} ${c2[0]} ${c2[1]} ${p3[0]} ${p3[1]}`;

    const g = el('g', { class: `lk${l.pv ? ' pv' : ''}${opt.selected === l.id ? ' on' : ''}${opt.fresh === l.id ? ' new' : ''}`, 'data-id': l.id }, svg);
    el('path', { class: 'lk-hit', d }, g);
    el('path', { class: 'lk-line', d, ...(opt.fresh === l.id ? { pathLength: 1 } : {}) }, g);
    for (const e of [A, B]) {
      if (!e.multi) continue;
      const t = e.side === 'top' ? 3 : -3; // 괄호 끝은 단어 쪽으로
      el('path', { class: 'lk-br', d: `M${e.xl + 1} ${e.y + t}L${e.xl + 1} ${e.y}L${e.xr - 1} ${e.y}L${e.xr - 1} ${e.y + t}` }, g);
    }
    // 화살촉은 끝부분 실제 곡선 방향 / 출발 쪽은 작은 점
    const headAtB = () => el('path', { class: 'lk-head', d: headPath(p3, backPoint(P, true)) }, g);
    const headAtA = () => el('path', { class: 'lk-head', d: headPath(p0, backPoint(P, false)) }, g);
    const dotAt = (pt) => el('circle', { class: 'lk-dot', cx: pt[0], cy: pt[1], r: 2.1 }, g);
    if (l.dir === 'fwd') { headAtB(); dotAt(p0); }
    else if (l.dir === 'back') { headAtA(); dotAt(p3); }
    else if (l.dir === 'both') { headAtA(); headAtB(); }

    if (l.label) {
      // 아치는 꼭대기, 줄 넘기는 도착 앞 줄 사이(lane)의 가운데
      const q = it.kind === 'arc' ? bez(P, 0.5) : [(p0[0] + p3[0]) / 2, c1[1]];
      labels.push({ g, text: l.label, x: q[0], y: q[1] });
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
