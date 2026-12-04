import { esc, fmtDate, lastOpenStr, todayStr, wordsOf } from './shared.js';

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

const settings = `<details class="book-options"><summary>다른 기기와 연결하거나 AI를 사용하려면</summary>
  <p>이 컴퓨터에서만 공부할 땐 설정을 건너뛰세요. 여러 기기에서 이어 쓰려면 <a href="#/settings/profile">프로필 및 기기</a>에서 연동 폴더를 고르세요.</p>
  <p><a href="#/settings/ai">AI 및 음성</a>에서 ChatGPT 로그인과 음성 서비스를 설정할 수 있어요. AI에 질문하면 해당 학습 내용이 외부로 전송돼요. 서비스에 따라 비용이 들 수 있어요.</p></details>`;

export function bookHTML(lang, rows, stats, nickname) {
  const { days, months, total, next, latest, complete } = bookProgress(rows);
  const today = todayStr();
  const scheduled = rows.find(d => d.date > today && d.date <= lastOpenStr());
  return `<div class="page book-page">
    <div class="book-kicker">내 교재 · ${lang.name}</div>
    <h1 class="title">${esc(nickname || '나')}의 ${lang.name} 교재</h1>
    <section class="book-cover">
      <strong>${total.toLocaleString('ko-KR')}문장</strong>
      <p>오늘까지 ${days.length}일 공부하고, 그중 ${complete}일은 다섯 문장 이상 썼어요.</p>
      <progress max="${next}" value="${total}" aria-label="다음 문장 목표"></progress>
      <p>${next.toLocaleString('ko-KR')}문장까지 ${next - total}문장 남았어요.</p>
      <div class="book-actions"><a href="#/day/${today}">오늘 공부하기</a>
        <a href="#/vocab">단어장 · ${stats.words}개</a><a href="#/saved">즐겨찾기</a></div>
    </section>
    <div class="book-actions"><button class="btn" id="book-tour">첫 사용 안내 다시 보기</button>
      ${latest && latest !== today ? `<a href="#/day/${latest}">마지막 학습일 열기</a>` : ''}
      ${scheduled ? `<a href="#/day/${scheduled.date}">내일 미리 쓴 ${scheduled.n}문장</a>` : ''}</div>
    ${settings}
    <h2>월별 목차</h2>
    ${[...months].map(([month, group], i) => `<details class="book-chapter" ${i ? '' : 'open'}>
      <summary>${month.slice(0,4)}년 ${Number(month.slice(5))}월 · ${group.length}일 · ${group.reduce((n,d) => n+d.n, 0)}문장</summary>
      <div>${group.map(d => `<a href="#/day/${d.date}">${fmtDate(d.date, 'short')}<span>${d.n}문장</span></a>`).join('')}</div>
    </details>`).join('') || '<p>첫 문장을 저장하면 여기에 날짜별 목차가 생겨요.</p>'}
  </div>`;
}

export function createGuide({ api, lang, nickname, state }) {
  let replay = false, finished = false, wordOpened = false, award = '';
  const clear = () => document.querySelectorAll('.book-target').forEach(e => e.classList.remove('book-target'));
  function draw() {
    clear();
    const box = document.querySelector('#day-guide');
    if (!box || !state.stats || state.route.name !== 'day' || state.day?.date !== todayStr()) return;
    const sentences = state.day.sentences;
    const guide = replay || (state.guide && !finished);
    const { latest, gap, total } = bookProgress(state.days);
    box.hidden = false;
    if (!guide) {
      if (award) box.innerHTML = `<div role="status"><b>${award}</b> <a href="#/book">내 교재 보기</a></div>`;
      else if (!sentences.length && gap >= 7) box.innerHTML = `<b>다시 만나 반가워요.</b> 지난번까지 ${total}문장을 모았어요. <a href="#/day/${latest}">마지막 문장 복습하기</a>`;
      else { box.hidden = true; box.replaceChildren(); }
      return;
    }
    const sent = sentences.find(s => wordsOf(s.hi).length);
    const input = document.querySelector('#pasteText');
    let heading, text, selector, button = '';
    if (!sentences.length) {
      heading = (nickname() ? esc(nickname()) + '님, ' : '') + '첫 문장을 남겨 볼까요?';
      text = '아래에 한국어와 ' + lang.name + '를 한 줄씩 넣고 추가하기를 누르세요. 예문도 직접 추가할 때만 저장돼요.';
      selector = '#pasteText';
      button = '<button class="btn primary" id="book-example">예문 넣기</button>';
    } else if (sent && !wordOpened) {
      heading = total === 1 ? '첫 문장이 내 교재에 담겼어요!' : '문장에서 단어를 골라 보세요';
      const tokens = wordsOf(sent.hi);
      const token = tokens.find(t => t.text === lang.ex.word) || tokens[0];
      selector = `.sent[data-id="${sent.id}"] .hi .w[data-i="${token.idx}"]`;
      text = '표시된 단어를 누르면 뜻과 메모를 적을 수 있어요. 뜻을 저장하면 단어장에 모여요.' +
        (token.text === lang.ex.word ? ' 이 단어의 뜻은 ‘' + esc(lang.ex.gloss) + '’예요.' : '');
      button = '<button class="btn" id="book-next">다음으로</button>';
    } else {
      heading = '다시 보고 싶은 문장에 별표를 남겨 보세요';
      selector = '.sent .bookmark';
      text = '별표를 누르면 즐겨찾기에서 다시 볼 수 있어요. 왼쪽 내 교재에서는 날짜별로 읽고, PDF 생성으로 연습지를 만들 수 있어요.';
    }
    box.innerHTML = `<div class="book-kicker">${!sentences.length ? 1 : sent && !wordOpened ? 2 : 3} / 3 · 첫 사용 안내</div>
      ${award && total > 1 ? `<b role="status">${award}</b>` : ''}
      <h2>${heading}</h2><p>${text}</p><div class="book-actions">${button}
      <button class="btn" id="book-skip">${sentences.length && (!sent || wordOpened) ? '안내 마치기' : '건너뛰기'}</button></div>${settings}`;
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
      const milestone = [365, 100, 30, 7].find(n => stats.days >= n && old.days < n);
      award = milestone ? `어느새 ${milestone}일치 교재가 완성됐어요!` :
        old.today < 5 && stats.today >= 5 ? '오늘의 다섯 문장을 채웠어요!' :
        !old.sentences ? '내 교재의 첫 문장을 저장했어요!' : '';
    },
  };
}
