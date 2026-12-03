// 소리 관리 화면 (사이드바 > 소리): 모든 문장의 소리 파일을 날짜별로 보고, 골라서 한 번에 만들기, 폴더 열기
// 만들기는 설정의 "기본 음성"으로, 문장마다 하나씩 서버에 부탁 (진행 표시·멈춤). 요금이 나가므로 먼저 글자 수를 보여 주고 확인
// 지우기는 아래 막대의 ⋯ 메뉴 안에만 (실수로 누르지 않게)
import { $, $$ } from './dom.js';
import { esc, fmtDate } from './shared.js';
import { playFile, stopSpeak } from './tts.js';

const VOICES = [['m', '남성'], ['f', '여성']];
const FILTERS = [['all', '전체'], ['none', '소리 없음'], ['changed', '문장 바뀜']];
const PLAY = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M5 3.2v9.6L12.6 8z" fill="currentColor"/></svg>';
const DL = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M8 2.5v7.5M4.8 7 8 10.2 11.2 7M3 13.2h10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const TRASH = 'M2.8 4.5h10.4M6.3 4.5V3h3.4v1.5M4.2 4.5l.6 8.5h6.4l.6-8.5M6.8 7v3.8M9.2 7v3.8';
const size = (b) => (b < 1024 * 1024 ? `${Math.max(b ? 1 : 0, Math.round(b / 1024))}KB` : `${(b / 1024 / 1024).toFixed(1)}MB`);
const shortName = (id) => String(id || '').replace(/^[a-z]{2,3}-[A-Z]{2}-/, '').replace(/Neural$/, '');

/** ctx: { api, toast, L, stale } */
export async function renderAudioPage(main, ctx) {
  const { api, toast, L } = ctx;
  const ui = { filter: 'all', sel: new Set(), job: null };
  let data = await api('GET', '/api/audio');
  if (ctx.stale()) return;

  const use = () => (data.use === 'f' ? 'f' : 'm');
  const url = (s, v) => `/api/audio/${s.id}/${v}?lang=${L.id}&v=${encodeURIComponent(s.audio[v].at || '')}`;
  const pick = (s) => s.audio[use()] || VOICES.map(([v]) => s.audio[v]).find(Boolean);
  const changed = (s) => VOICES.some(([v]) => s.audio[v]?.changed);
  const need = (s) => { const a = pick(s); return !a || a.changed; };
  const shown = () => data.sentences.filter((s) => s.hi.trim() && (ui.filter === 'all' || (ui.filter === 'none' ? !pick(s) : changed(s))));

  function cell(s) {
    const html = VOICES.filter(([v]) => s.audio[v]).map(([v, t]) => {
      const a = s.audio[v];
      return `<span class="au-file"><button class="au-play${a.changed ? ' changed' : ''}" data-a="play" data-v="${v}" title="${t} · ${esc(a.file)}${a.changed ? ' · 문장이 바뀜' : ''}">${PLAY}<span>${esc(a.speaker)}</span></button>`
        + `<a class="au-dl" href="${url(s, v)}&dl=1" title="받기" aria-label="받기">${DL}</a></span>`;
    }).join('');
    return html || '<span class="au-none">—</span>';
  }
  function rowsHTML() {
    const list = shown();
    if (!list.length) return `<div class="empty">${ui.filter === 'all' ? '아직 문장이 없어요.' : '해당하는 문장이 없어요.'}</div>`;
    let html = '', date = '';
    for (const s of list) {
      if (s.date !== date) {
        date = s.date;
        const ids = list.filter((x) => x.date === date).map((x) => x.id);
        const all = ids.every((id) => ui.sel.has(id));
        html += `<div class="au-day"><label class="chk"><input type="checkbox" data-a="day" data-date="${date}" ${all ? 'checked' : ''} /> ${fmtDate(date, 'short')}</label><a href="#/day/${date}">열기</a></div>`;
      }
      html += `<div class="au-row" data-id="${s.id}">
        <input type="checkbox" data-a="one" ${ui.sel.has(s.id) ? 'checked' : ''} aria-label="${s.pos}번 문장 선택" />
        <span class="au-no">${s.pos}</span>
        <div class="au-txt"><p lang="${L.html}">${esc(s.hi)}</p><small>${esc(s.ko)}</small></div>
        <div class="au-c">${cell(s)}</div>
      </div>`;
    }
    return html;
  }
  // 아래 막대: 고른 게 있을 때만
  function barHTML() {
    const n = ui.sel.size;
    if (!n) return '';
    return `<span class="au-n">${n}문장 선택</span>`
      + (data.connected ? '<button class="btn primary" data-a="make">소리 만들기</button>' : '')
      + '<span class="sp"></span><button class="btn ghost" data-a="clear">선택 해제</button>'
      + '<span class="au-more"><button class="btn ghost au-morebtn" data-a="more" title="더 보기" aria-label="더 보기">⋯</button></span>';
  }
  // 화면은 page 하나, 다시 그릴 때는 그 안만 (듣는 함수는 page에 → 다른 화면으로 가면 같이 사라짐)
  main.innerHTML = '<div class="page au-page"></div>';
  const page = main.firstElementChild;
  function draw() {
    const who = data.connected ? `<span>이번 달 Azure ${(data.usage?.chars || 0).toLocaleString()}자</span>` : '<a href="#/settings">Azure 연결</a>';
    page.innerHTML = `
      <h1 class="title">소리</h1>
      <div class="meta"><span>파일 ${data.files}개 · ${size(data.bytes)}</span><span class="dot"></span>${who}
        <span class="sp"></span><button class="btn" data-a="open">폴더 열기</button></div>
      <div class="au-tools">
        <div class="chips">${FILTERS.map(([k, t]) => `<button class="chip ${ui.filter === k ? 'on' : ''}" data-a="filter" data-f="${k}">${t}</button>`).join('')}</div>
        <span class="sp"></span>
        <label class="chk"><input type="checkbox" data-a="all" /> 모두 선택</label>
      </div>
      <div class="au-head"><span></span><span></span><span>문장</span><span>소리</span></div>
      <div id="au-list">${rowsHTML()}</div>
      <div class="au-bar">${barHTML()}</div>`;
    drawBar();
  }
  function drawBar() {
    const bar = $('.au-bar', page);
    bar.innerHTML = barHTML();
    bar.hidden = !ui.sel.size;
  }
  const redrawList = () => { $('#au-list', page).innerHTML = rowsHTML(); drawBar(); };
  const findS = (id) => data.sentences.find((s) => s.id === id);
  const reload = async () => { data = await api('GET', '/api/audio'); if (!ctx.stale()) draw(); };
  const closeMenu = () => $('.au-menu', page)?.remove();

  async function makeMany(btn) {
    if (ui.job) { ui.job.stop = true; return; }
    const v = use();
    const list = [...ui.sel].map(findS).filter((s) => s && s.hi.trim() && need(s));
    if (!list.length) { toast('고른 문장은 이미 소리가 있어요'); return; }
    const chars = list.reduce((n, s) => n + s.hi.trim().length, 0);
    const who = `${v === 'm' ? '남성' : '여성'} 음성(${shortName(data.voices?.[v])})`;
    if (!confirm(`${who}으로 ${list.length}문장 · ${chars.toLocaleString()}자를 만들어요.`)) return;
    const job = (ui.job = { stop: false });
    let done = 0;
    try {
      for (const s of list) {
        if (job.stop || ctx.stale()) break;
        btn.textContent = `멈춤 ${done}/${list.length}`;
        try { const r = await api('POST', `/api/audio/${s.id}`, { voice: v }); s.audio = r.audio; data.usage = r.usage; } catch { break; }
        done++;
      }
    } finally {
      ui.job = null;
      if (!ctx.stale()) { await reload(); if (done) toast(`소리 ${done}개를 만들었어요`); }
    }
  }
  async function delMany() {
    const n = [...ui.sel].filter((id) => pick(findS(id) || { audio: {} })).length;
    if (!n) { toast('고른 문장에 소리 파일이 없어요'); return; }
    if (!confirm(`${n}문장의 소리 파일을 지울까요?`)) return;
    stopSpeak();
    try { await api('DELETE', '/api/audio', { items: [...ui.sel].map((id) => ({ id })) }); ui.sel.clear(); await reload(); } catch {}
  }

  draw();
  page.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-a]');
    if (!e.target.closest('.au-more')) closeMenu();
    if (!b || b.tagName === 'INPUT') return;
    const a = b.dataset.a, row = b.closest('.au-row'), s = row && findS(Number(row.dataset.id));
    if (a === 'play' && s) playFile(url(s, b.dataset.v), { key: `au${s.id}${b.dataset.v}`, onState: (st) => b.classList.toggle('playing', st === 'playing') }).catch(() => {});
    if (a === 'open') api('POST', '/api/audio/open').catch(() => {});
    if (a === 'filter') { ui.filter = b.dataset.f; $$('[data-a="filter"]', page).forEach((x) => x.classList.toggle('on', x === b)); redrawList(); }
    if (a === 'clear') { ui.sel.clear(); redrawList(); }
    if (a === 'make') makeMany(b);
    if (a === 'more') {
      if ($('.au-menu', page)) { closeMenu(); return; }
      b.insertAdjacentHTML('afterend', `<div class="smenu au-menu"><button class="danger" data-a="del"><svg class="mi" viewBox="0 0 16 16" aria-hidden="true"><path d="${TRASH}"/></svg>소리 파일 지우기</button></div>`);
    }
    if (a === 'del') { closeMenu(); delMany(); }
  });
  page.addEventListener('change', (e) => {
    const c = e.target, a = c.dataset.a;
    if (a === 'one') { const id = Number(c.closest('.au-row').dataset.id); c.checked ? ui.sel.add(id) : ui.sel.delete(id); }
    if (a === 'day') for (const s of shown().filter((x) => x.date === c.dataset.date)) c.checked ? ui.sel.add(s.id) : ui.sel.delete(s.id);
    if (a === 'all') for (const s of shown()) c.checked ? ui.sel.add(s.id) : ui.sel.delete(s.id);
    if (a) redrawList();
  });
}
