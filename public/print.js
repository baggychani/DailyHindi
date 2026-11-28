import { renderHindi, esc, fmtDate, noteToHTML, noteToPlain } from './shared.js';
import { renderRoman } from './roman.js';
import { drawLinks } from './links.js';
import { drawMarks, applyBreakSpace } from './marks.js';

const P = new URLSearchParams(location.search);
const o = {
  date: P.get('date'),
  mode: P.get('mode') || 'both',      // both | hi | ko
  ann: P.get('ann') !== '0',
  rom: P.get('rom') !== '0',
  notes: P.get('notes') !== '0',
  links: P.get('links') !== '0',
  marks: P.get('marks') !== '0',
  layout: P.get('layout') || 'flow',  // flow | half | full
  lines: Number(P.get('lines') || 6),
  rule: P.get('rule') || 'line',      // line | dot | grid | blank
  gap: Number(P.get('gap') || 9),
  size: Number(P.get('size') || 16),
  preview: P.get('preview') === '1',
};

const MM = 96 / 25.4;
const USABLE = 297 - 13 - 10 - 13 - 6 - 6; // 시트 높이 - 패딩 - 헤더 - 푸터 - 본문 위 여백 (mm)
const BETWEEN = 5;                         // 블록 사이 (mm)

document.documentElement.style.setProperty('--hisize', `${o.size}pt`);
document.documentElement.style.setProperty('--gap', `${o.gap}mm`);

const d = await (await fetch(`/api/day/${o.date}`)).json();
const n = d.sentences.length;
document.title = `DailyHindi ${o.date}`;

// ── 블록 텍스트
function textHTML(s, i) {
  const hi = `<p class="hi" lang="hi" data-sid="${s.id}">${renderHindi(s.hi, s.words, { showAnn: o.ann })}</p>` +
    (o.rom ? `<p class="rom">${renderRoman(s.hi, d.pron)}</p>` : '');
  const ko = (main) => `<p class="ko${main ? ' main' : ''}">${esc(s.ko)}</p>`;
  let body = o.mode === 'hi' ? hi : o.mode === 'ko' ? ko(true) : hi + ko(false);
  if (o.notes && noteToPlain(s.note).trim()) body += `<p class="nt">${noteToHTML(s.note.trim())}</p>`;
  return `<div class="bt"><div class="bn"><span>${i + 1}</span></div><div>${body}</div></div>`;
}

function rulesHTML(h) {
  if (h <= 0) return '';
  const cls = `rules r-${o.rule}`;
  if (o.rule === 'grid') return `<div class="${cls}" style="height:${Math.floor(h / 5) * 5}mm"></div>`;
  if (o.rule === 'blank') return `<div class="${cls}" style="height:${h}mm"></div>`;
  const k = Math.max(1, Math.floor(h / o.gap));
  return `<div class="${cls}">${'<div class="ln"></div>'.repeat(k)}</div>`;
}

// ── 높이 측정 (폰트 로드 후)
const measure = document.getElementById('measure');
measure.innerHTML = d.sentences.map((s, i) => `<div class="m">${textHTML(s, i)}</div>`).join('');
await document.fonts.ready;
await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
// 연결 화살표: 아치 높이만큼 줄 간격이 넓어지므로 그린 뒤에 높이를 잰다
const byId = new Map(d.sentences.map((s) => [String(s.id), s]));
const drawAll = (root) => {
  for (const hi of root.querySelectorAll('.hi[data-sid]')) {
    const s = byId.get(hi.dataset.sid);
    // 구 뜻은 단어 뜻(ann)을 켰을 때만. 화살표와 줄 간격을 함께 정하므로 같은 함수로
    if (o.marks) applyBreakSpace(hi, s?.breaks || []); // 빗금 자리를 먼저 벌림
    drawLinks(hi, o.links ? s?.links || [] : [], { base: 14, phrases: o.ann ? s?.phrases || [] : [], marks: o.marks ? s?.marks || [] : [] });
    if (o.marks) drawMarks(hi, s?.marks || [], s?.breaks || []);
  }
};
drawAll(measure);
const textH = [...measure.children].map((el) => el.getBoundingClientRect().height / MM);

const blocks = d.sentences.map((s, i) => {
  const th = textH[i];
  let rulesH;
  if (o.layout === 'flow') rulesH = o.lines * o.gap;
  else {
    const slot = o.layout === 'half' ? (USABLE - BETWEEN) / 2 : USABLE;
    rulesH = slot - th - 2.5;
    if (o.rule === 'line' || o.rule === 'dot') rulesH = Math.floor(rulesH / o.gap) * o.gap;
  }
  return { h: th + 2 + Math.max(0, rulesH), html: textHTML(s, i) + rulesHTML(rulesH), forceNew: o.layout === 'full' || (o.layout === 'half' && i % 2 === 0) };
});

// ── 정답 (연습 모드에서 숨긴 쪽)
if (o.mode !== 'both' && n) {
  const title = o.mode === 'ko' ? '정답 — 힌디어' : '정답 — 한국어 해석';
  measure.innerHTML = `<div class="m"><p class="ans-h">${title}</p></div>` +
    d.sentences.map((s, i) => `<div class="m"><div class="ans"><div class="bn"><span>${i + 1}</span></div>${
      o.mode === 'ko' ? `<div><p class="hi" lang="hi">${renderHindi(s.hi, s.words, { showAnn: o.ann })}</p>${o.rom ? `<p class="rom">${renderRoman(s.hi, d.pron)}</p>` : ''}</div>` : `<p class="ko">${esc(s.ko)}</p>`
    }</div></div>`).join('');
  await document.fonts.ready;
  const els = [...measure.children];
  els.forEach((el, i) => blocks.push({
    h: el.getBoundingClientRect().height / MM, html: el.innerHTML, tight: true, forceNew: i === 0,
  }));
}
measure.remove();

// ── 페이지 나누기
const pages = [];
let cur = null, used = 0;
for (const b of blocks) {
  const add = (used > 0 && !b.tight ? BETWEEN : 0) + b.h;
  if (!cur || b.forceNew || used + add > USABLE + 0.5) { cur = []; pages.push(cur); used = b.h; }
  else used += add;
  cur.push(b);
}
if (!pages.length) pages.push([]);

const range = n ? `#${d.offset + 1}–${d.offset + n}` : '';
const modeLabel = { both: '', hi: ' · 해석 연습', ko: ' · 작문 연습' }[o.mode];
document.getElementById('sheets').innerHTML = pages.map((blks, pi) => `
  <section class="sheet">
    <header class="sh">
      <span class="logo">अ</span>
      <span class="t">${fmtDate(o.date, 'full')}</span>
      <span class="s">Day ${d.dayNo}${modeLabel}</span>
      <span class="sp"></span>
      <span class="box">복습 □ □ □</span>
    </header>
    <div class="content">${blks.map((b) => `<div class="blk"${b.tight ? ' style="margin-top:0"' : ''}>${b.html}</div>`).join('')}</div>
    <footer class="sf"><span>DailyHindi · 문장 ${range}</span><span>${pi + 1} / ${pages.length}</span></footer>
  </section>`).join('');

if (o.preview) {
  const fit = () => {
    const w = 210 * MM + 48;
    document.documentElement.style.setProperty('--z', Math.min(1, document.documentElement.clientWidth / w).toFixed(3));
  };
  fit();
  addEventListener('resize', fit);
}
await document.fonts.ready;
drawAll(document.getElementById('sheets'));
document.body.dataset.ready = '1';
