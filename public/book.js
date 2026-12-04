import { esc, fmtDate, todayStr, wordsOf } from './shared.js';

// 내 교재(#/book)·첫 사용 안내·오래 쉬었을 때 링크: 잠시 숨김 (코드는 그대로, true로 바꾸면 다시 켜짐)
// 안내 다시 보기가 실제 오늘 기록에 문장을 넣게 되는 등 다듬을 것이 남아 있음
export const BOOK_ON = false;

export function bookProgress(rows, today = todayStr()) {
  const days = rows.filter(d => d.date <= today && d.n > 0).sort((a, b) => b.date.localeCompare(a.date));
  const total = days.reduce((n, d) => n + d.n, 0);
  const latest = days[0]?.date;
  const gap = latest ? Math.max(0, Math.round((Date.parse(today) - Date.parse(latest)) / 86400000) - 1) : 0;
  const marks = [1, 5, 25, 50, 100, 250, 500, 1000, 1825];
  const next = marks.find(n => n > total) || (Math.floor(total / 500) + 1) * 500;
  const months = new Map();
  for (const row of days) {
    const month = row.date.slice(0, 7);
    if (!months.has(month)) months.set(month, []);
    months.get(month).push(row);
  }
  return { days, months, total, next, latest, gap, complete: days.filter(d => d.n >= 5).length };
}

export function trackStudy(detail) {
  document.dispatchEvent(new CustomEvent('study-step', { detail }));
}

// 오늘·단어장·즐겨찾기·설정으로 가는 버튼은 사이드바에 있으니 여기엔 두지 않음 (같은 버튼 두 군데 금지)
export function bookHTML(lang, rows, stats, nickname) {
  const { days, months, total, next, complete } = bookProgress(rows);
  const num = n => n.toLocaleString('ko-KR');
  return `<div class="page book-page">
    <div class="book-head"><h1 class="title">${esc(nickname || '나')}의 ${lang.name} 교재</h1>
      <button class="btn" id="book-tour">안내 다시 보기</button></div>
    <section class="book-cover">
      <strong>${num(total)}문장</strong>
      <div class="book-stats"><span>공부한 날 ${num(days.length)}일</span><span>5문장 채운 날 ${num(complete)}일</span><span>단어 ${num(stats.words || 0)}개</span></div>
      <progress max="${next}" value="${total}" aria-label="다음 목표"></progress>
      <div class="book-goal">다음 목표 ${num(next)}문장</div>
    </section>
    <h2>목차</h2>
    ${[...months].map(([month, group], i) => `<details class="book-chapter" ${i ? '' : 'open'}>
      <summary>${month.slice(0,4)}년 ${Number(month.slice(5))}월 · ${group.length}일 · ${group.reduce((n,d) => n+d.n, 0)}문장</summary>
      <div>${group.map(d => `<a href="#/day/${d.date}">${fmtDate(d.date, 'short')}<span>${d.n}문장</span></a>`).join('')}</div>
    </details>`).join('') || '<p class="book-empty">아직 문장이 없어요</p>'}
  </div>`;
}

export function createGuide({ api, lang, nickname, state }) {
  let replay = false, finished = false, wordOpened = false, award = '';
  const clear = () => document.querySelectorAll('.book-target').forEach(e => e.classList.remove('book-target'));
  function draw() {
    clear();
    const box = document.querySelector('#day-guide');
    if (!BOOK_ON || !box || !state.stats || state.route.name !== 'day' || state.day?.date !== todayStr()) return;
    const sentences = state.day.sentences;
    const guide = replay || (state.guide && !finished);
    const { latest, gap } = bookProgress(state.days);
    box.hidden = false;
    if (!guide) {
      if (award) box.innerHTML = `<b role="status">${award}</b>`;
      else if (!sentences.length && gap >= 7) box.innerHTML = `<b>${gap + 1}일 만이에요</b> · <a href="#/day/${latest}">마지막 공부한 날</a>`;
      else { box.hidden = true; box.replaceChildren(); }
      return;
    }
    // 안내는 한 줄씩만 (붙여넣기 형식은 붙여넣기 칸이 이미 설명함)
    const sent = sentences.find(s => wordsOf(s.hi).length);
    const input = document.querySelector('#pasteText');
    let heading, text = '', selector, button = '';
    const step = !sentences.length ? 1 : sent && !wordOpened ? 2 : 3;
    if (step === 1) {
      heading = (nickname() ? esc(nickname()) + '님, ' : '') + '첫 문장을 넣어 보세요';
      selector = '#pasteText';
      button = '<button class="btn primary" id="book-example">예문 넣기</button>';
    } else if (step === 2) {
      heading = '단어를 눌러 보세요';
      const tokens = wordsOf(sent.hi);
      const token = tokens.find(t => t.text === lang.ex.word) || tokens[0];
      selector = `.sent[data-id="${sent.id}"] .hi .w[data-i="${token.idx}"]`;
      text = '뜻을 적으면 단어장에 모여요' + (token.text === lang.ex.word ? ` (뜻: ${esc(lang.ex.gloss)})` : '');
      button = '<button class="btn" id="book-next">다음</button>';
    } else {
      heading = '별표를 눌러 보세요';
      selector = '.sent .bookmark';
      text = '별표한 문장은 즐겨찾기에 모여요';
    }
    box.innerHTML = `<div class="book-kicker">${step} / 3</div>
      ${award ? `<b role="status">${award}</b>` : ''}
      <h2>${heading}</h2>${text ? `<p>${text}</p>` : ''}<div class="book-actions">${button}
      <button class="btn" id="book-skip">${step === 3 ? '마치기' : '건너뛰기'}</button></div>`;
    const mark = () => {
      clear();
      document.querySelector(input?.value.trim() ? '#pasteGo' : selector)?.classList.add('book-target');
    };
    mark();
    const sample = box.querySelector('#book-example');
    if (sample && input) {
      const update = () => { sample.disabled = !!input.value.trim(); mark(); };
      input.oninput = update;
      update();
      sample.onclick = () => {
        if (input.value.trim()) return;
        input.value = lang.ex.ko + '\t' + lang.ex.sent;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        document.querySelector('#pasteGo').focus();
        trackStudy('example');
      };
    }
    const next = box.querySelector('#book-next');
    if (next) next.onclick = () => { wordOpened = true; draw(); };
    box.querySelector('#book-skip').onclick = finish;
  }
  async function finish() {
    if (state.guide) {
      try { await api('POST', '/api/guide/done', {}); } catch { return; }
    }
    replay = false;
    finished = true;
    state.guide = false;
    const input = document.querySelector('#pasteText');
    if (input) input.oninput = null;
    trackStudy('guide');
    draw();
  }
  return {
    draw, clear,
    replay() { replay = true; wordOpened = false; award = ''; location.hash = '/day/' + todayStr(); },
    word() { trackStudy('word'); if ((replay || state.guide) && !wordOpened) { wordOpened = true; draw(); } },
    saved() { trackStudy('star'); if ((replay || state.guide) && wordOpened) finish(); },
    progress(old, stats) {
      if (!old || stats.sentences <= old.sentences) { if (old && stats.sentences < old.sentences) award = ''; return; }
      trackStudy('sentence');
      if (!old.done && stats.done) trackStudy('goal');
      // 저장은 알림이, 오늘 5문장은 불꽃이 이미 알려 줌 → 여기선 공부한 날 수만
      const milestone = [365, 100, 30, 7].find(n => stats.days >= n && old.days < n);
      award = milestone ? `공부한 날 ${milestone}일` : '';
    },
  };
}
