import { renderHindi, esc, fmtDate, noteToHTML, noteToPlain } from './shared.js';
import { renderRoman } from './roman.js';
import { BOOT_LANG } from './boot.js';
import { langOf } from './lang.js';

import { drawLinks } from './links.js';
import { drawMarks, applyBreakSpace, fitGloss } from './marks.js';

const P = new URLSearchParams(location.search);
const L = langOf(P.get('lang') || BOOT_LANG);
document.documentElement.dataset.lang = L.id;
function choice(key, values) {
  const value = P.get(key);
  return values.includes(value) ? value : values[0];
}
function number(key, fallback, min, max, step = 1) {
  const value = Number(P.get(key) ?? fallback);
  return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value / step) * step)) : fallback;
}

const o = {
  date: P.get('date'),
  mode: choice('mode', ['both', 'hi', 'ko']),
  ann: P.get('ann') !== '0',
  rom: L.rom && P.get('rom') !== '0', // 로마자가 필요 없는 언어(스페인어)는 늘 끔
  notes: P.get('notes') !== '0',
  links: P.get('links') !== '0',
  marks: P.get('marks') !== '0',
  layout: choice('layout', ['flow', 'half', 'full']),
  lines: number('lines', 6, 2, 16),
  rule: choice('rule', ['line', 'dot', 'grid', 'blank']),
  gap: number('gap', 9, 6, 13, 0.5),
  size: number('size', 16, 12, 22),
  preview: P.get('preview') === '1',
};

const MM = 96 / 25.4;
// A4의 패딩, 헤더, 푸터와 본문 위 여백을 뺀 높이. 서브픽셀 반올림 여유도 둠.
const USABLE = 297 - 13 - 10 - 13 - 6 - 6 - 0.5;
const BETWEEN = 5;
const measure = document.getElementById('measure');
const sheets = document.getElementById('sheets');
const ruled = o.rule === 'line' || o.rule === 'dot';
const ruleStep = ruled ? o.gap : o.rule === 'grid' ? 5 : 1;

document.documentElement.style.setProperty('--hisize', o.size + 'pt');
document.documentElement.style.setProperty('--gap', o.gap + 'mm');

function frame(body, n, cls = 'bt') {
  return '<div class="' + cls + '"><div class="bn">' + (n ? '<span>' + n + '</span>' : '') + '</div><div>' + body + '</div></div>';
}

function rules(count) {
  const content = ruled ? '<div class="ln"></div>'.repeat(count) : '';
  const style = ruled ? '' : ' style="height:' + count * ruleStep + 'mm"';
  return '<div class="rules r-' + o.rule + '"' + style + '>' + content + '</div>';
}

// 칩과 단어 span은 한 조각으로 보존하고, 오래 이어진 일반 문자열도 나눌 수 있게 함.
function inlineParts(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const segmenter = new Intl.Segmenter();
  return [...tpl.content.childNodes].flatMap((node) => {
    if (node.nodeType !== Node.TEXT_NODE) return [node.outerHTML];
    return (node.data.match(/\n|[^\S\n]+|\S+/gu) || []).flatMap((text) =>
      text.length <= 120 ? [esc(text)] : [...segmenter.segment(text)].map(({ segment }) => esc(segment)));
  });
}

async function build() {
  const job = P.get('job');
  const url = job ? '/api/pdf/input/' + encodeURIComponent(job) : '/api/day/' + encodeURIComponent(o.date);
  const response = await fetch(url, { headers: { 'x-dh-lang': L.id } });
  if (!response.ok) throw new Error('날짜의 문장을 불러오지 못했어요.');
  const day = await response.json();
  const n = day.sentences.length;
  const byId = new Map(day.sentences.map((s) => [String(s.id), s]));
  document.title = L.app + ' ' + o.date;

  function drawAll(root) {
    for (const hi of root.querySelectorAll('.hi[data-sid]')) {
      const s = byId.get(hi.dataset.sid);
      if (o.ann) fitGloss(hi); // 긴 뜻만큼 단어 사이 벌리기
      if (o.marks) applyBreakSpace(hi, s.breaks, null, null, s.marks);
      drawLinks(hi, o.links ? s.links : [], { base: 14, phrases: o.ann ? s.phrases : [], marks: o.marks ? s.marks : [] });
      if (o.marks) drawMarks(hi, s.marks, s.breaks);
    }
  }

  const hi = (s, answer = false) => ({
    open: '<p class="hi" lang="' + L.html + '"' + (answer ? '' : ' data-sid="' + s.id + '"') + '>',
    inner: renderHindi(s.hi, s.words, { showAnn: o.ann }),
  });
  const ko = (s, primary = false) => ({ open: '<p class="ko' + (primary ? ' main' : '') + '">', inner: esc(s.ko) });
  const rom = (s) => ({ open: '<p class="rom">', inner: renderRoman(s.hi, day.pron) });
  const paragraph = (part) => part.open + part.inner + '</p>';
  const exercises = day.sentences.map((s, i) => {
    const parts = o.mode === 'ko' ? [ko(s, true)] : [hi(s), ...(o.rom ? [rom(s)] : []), ...(o.mode === 'both' ? [ko(s)] : [])];
    if (o.notes && noteToPlain(s.note).trim()) parts.push({ open: '<p class="nt">', inner: noteToHTML(s.note.trim()) });
    return { parts, n: i + 1, cls: 'bt' };
  });
  const answers = o.mode === 'both' ? [] : day.sentences.map((s, i) => ({
    parts: o.mode === 'hi' ? [ko(s)] : [hi(s, true), ...(o.rom ? [rom(s)] : [])], n: i + 1, cls: 'ans',
  }));
  const answerHeading = '<p class="ans-h">정답 — ' + (o.mode === 'ko' ? L.name : '한국어 해석') + '</p>';
  const fullText = ({ parts, n, cls }) => frame(parts.map(paragraph).join(''), n, cls);
  const block = (content) => '<div class="blk">' + content + '</div>';

  // 화면에 쓰는 글꼴과 굵기를 먼저 모두 로드하고, 그 상태에서 쪽을 나눔.
  const samples = [...exercises, ...answers];
  measure.innerHTML = samples.map((item) => block(fullText(item))).join('') + (answers.length ? block(answerHeading) : '');
  await document.fonts.ready;
  drawAll(measure);
  const heights = new Map(samples.map((item, i) => [item, measure.children[i].getBoundingClientRect().height / MM]));
  const headingHeight = answers.length ? measure.lastElementChild.getBoundingClientRect().height / MM : 0;

  function height(html) {
    measure.innerHTML = block(html);
    drawAll(measure);
    return measure.firstElementChild.getBoundingClientRect().height / MM;
  }

  const pages = [[]];
  let page = pages[0], used = 0;
  function nextPage() {
    if (!page.length) return;
    page = [];
    pages.push(page);
    used = 0;
  }
  function fits(h, gap) {
    return used + (page.length ? gap : 0) + h <= USABLE;
  }
  function put(html, h, gap) {
    if (h > USABLE) throw new Error('한 줄의 높이가 인쇄 가능 영역보다 커요.');
    if (!fits(h, gap)) nextPage();
    const top = page.length ? gap : 0;
    page.push('<div class="blk" style="margin-top:' + top + 'mm">' + html + '</div>');
    used += top + h;
  }

  function putText(item, gap) {
    const whole = heights.get(item);
    if (whole <= USABLE) {
      put(fullText(item), whole, gap);
      return;
    }
    let label = item.n;
    for (const part of item.parts) {
      const parts = inlineParts(part.inner);
      const wrap = (inner) => frame(paragraph({ ...part, inner }), label, item.cls);
      for (let at = 0; at < parts.length;) {
        let lo = 1, hi = parts.length - at, best = 0, bestHeight = 0;
        while (lo <= hi) {
          const count = Math.floor((lo + hi) / 2);
          const h = height(wrap(parts.slice(at, at + count).join('')));
          if (fits(h, gap)) { best = count; bestHeight = h; lo = count + 1; }
          else hi = count - 1;
        }
        if (!best) {
          if (!page.length) throw new Error('인쇄 영역에 들어가지 않는 문장이나 메모가 있어요.');
          nextPage();
          continue;
        }
        put(wrap(parts.slice(at, at + best).join('')), bestHeight, gap);
        at += best;
        label = null;
        gap = 0;
        if (at < parts.length) nextPage();
      }
    }
  }

  for (const item of exercises) {
    const textHeight = heights.get(item);
    const slot = o.layout === 'half' ? (USABLE - BETWEEN) / 2 : USABLE;
    let count = o.layout === 'flow'
      ? Math.floor(o.lines * o.gap / ruleStep + 0.001)
      : Math.max(0, Math.floor((slot - textHeight - 2) / ruleStep));
    const total = textHeight + (count ? 2 + count * ruleStep : 0);
    if (o.layout === 'full' || (o.layout === 'half' && item.n % 2 === 1)) nextPage();

    if (total <= USABLE) {
      put(fullText(item) + (count ? rules(count) : ''), total, BETWEEN);
      continue;
    }
    putText(item, BETWEEN);
    while (count > 0) {
      const fitsHere = Math.min(count, Math.floor((USABLE - used - 2) / ruleStep));
      if (fitsHere <= 0) {
        nextPage();
        continue;
      }
      put(rules(fitsHere), 2 + fitsHere * ruleStep, 0);
      count -= fitsHere;
    }
  }

  if (answers.length) {
    nextPage();
    put(answerHeading, headingHeight, 0);
    for (const item of answers) putText(item, 0);
  }
  measure.remove();

  const range = n ? '#' + (day.offset + 1) + '–' + (day.offset + n) : '';
  const modeLabel = { both: '', hi: ' · 해석 연습', ko: ' · 작문 연습' }[o.mode];
  // 머리 아이콘: 그 언어 국기 (3:2가 아닌 국기는 flagBg로 위아래를 채움 — 앱 언어 메뉴와 같음)
  const flag = '<span class="flag"><img src="' + L.flag + '" alt=""' + (L.flagBg ? ' class="fit" style="background:' + L.flagBg + '"' : '') + '></span>';
  sheets.innerHTML = pages.map((blocks, i) => '<section class="sheet">' +
    '<header class="sh">' + flag + '<span class="t">' + fmtDate(o.date, 'full') + '</span>' +
    '<span class="s">Day ' + day.dayNo + modeLabel + '</span><span class="sp"></span><span class="box">복습 □ □ □</span></header>' +
    '<div class="content">' + blocks.join('') + '</div><footer class="sf"><span>' + L.app + ' · 문장 ' + range +
    '</span><span>' + (i + 1) + ' / ' + pages.length + '</span></footer></section>').join('');

  await document.fonts.ready;
  // 국기 그림이 다 그려진 뒤에 PDF로 (못 읽으면 빈 자리로 두고 계속)
  await Promise.all([...sheets.querySelectorAll('.sh img')].map((img) => img.decode().catch(() => {})));
  drawAll(sheets);
  for (const sheet of sheets.children) {
    const footer = sheet.querySelector('.sf').getBoundingClientRect();
    const last = sheet.querySelector('.content').lastElementChild?.getBoundingClientRect();
    if (footer.bottom > sheet.getBoundingClientRect().bottom + 0.5 || (last && last.bottom > footer.top + 0.5)) {
      throw new Error('페이지에 담기지 않은 내용이 있어 저장을 중단했어요.');
    }
  }

  if (o.preview) {
    const fit = () => document.documentElement.style.setProperty('--z',
      Math.min(1, document.documentElement.clientWidth / (210 * MM + 48)).toFixed(3));
    fit();
    addEventListener('resize', fit);
  }
  document.body.dataset.ready = '1';
}

try {
  await build();
} catch (error) {
  document.body.dataset.error = error.message;
  measure.remove();
  sheets.textContent = '인쇄 미리보기를 준비하지 못했어요. ' + error.message;
}
