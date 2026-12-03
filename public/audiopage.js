// 소리 관리 화면 (사이드바 > 소리): 모든 문장의 소리 파일을 날짜별로 보고, 골라서 한 번에 만들기·지우기, 폴더 열기
// 만들기는 문장마다 하나씩 서버에 부탁 (진행 표시·멈춤). 요금이 나가므로 먼저 글자 수를 보여 주고 확인
import { $, $$ } from './dom.js';
import { esc, fmtDate } from './shared.js';
import { playFile, stopSpeak } from './tts.js';

const VOICES = [['f', '여성'], ['m', '남성']];
const FILTERS = [['all', '전체'], ['none', '소리 없음'], ['changed', '문장 바뀜']];
const PLAY = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M5 3.2v9.6L12.6 8z" fill="currentColor"/></svg>';
const DL = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M8 2.5v7.5M4.8 7 8 10.2 11.2 7M3 13.2h10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const size = (b) => (b < 1024 * 1024 ? `${Math.max(b ? 1 : 0, Math.round(b / 1024))}KB` : `${(b / 1024 / 1024).toFixed(1)}MB`);

/** ctx: { api, toast, L, stale } */
export async function renderAudioPage(main, ctx) {
  const { api, toast, L } = ctx;
  const ui = { filter: 'all', sel: new Set(), job: null };
  let data = await api('GET', '/api/audio');
  if (ctx.stale()) return;

  const url = (s, v) => `/api/audio/${s.id}/${v}?lang=${L.id}&v=${encodeURIComponent(s.audio[v].at || '')}`;
  const missing = (s) => VOICES.some(([v]) => !s.audio[v]);
  const changed = (s) => VOICES.some(([v]) => s.audio[v]?.changed);
  const shown = () => data.sentences.filter((s) => s.hi.trim() && (ui.filter === 'all' || (ui.filter === 'none' ? missing(s) : changed(s))));

  function cell(s, v) {
    const a = s.audio[v];
    if (!a) return '<span class="au-none">—</span>';
    return `<button class="au-play${a.changed ? ' changed' : ''}" data-a="play" data-v="${v}" title="${esc(a.file)}${a.changed ? ' · 문장이 바뀜' : ''}">${PLAY}<span>${esc(a.speaker)}</span></button>`
      + `<a class="au-dl" href="${url(s, v)}&dl=1" title="받기" aria-label="받기">${DL}</a>`;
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
        ${VOICES.map(([v]) => `<div class="au-c">${cell(s, v)}</div>`).join('')}
      </div>`;
    }
    return html;
  }
  function barHTML() {
    const n = ui.sel.size;
    return n
      ? `<span>${n}문장</span>${data.connected ? VOICES.map(([v, t]) => `<button class="btn" data-a="make" data-v="${v}">${t} 만들기</button>`).join('') : ''}<button class="btn ghost danger-text" data-a="del">지우기</button><span class="sp"></span><button class="btn ghost" data-a="clear">선택 해제</button>`
      : `<span class="au-hint">${data.connected ? '문장을 골라 한 번에 만들거나 지워요' : '설정에서 Azure TTS를 연결하면 만들 수 있어요'}</span>`;
  }
  // 화면은 page 하나, 다시 그릴 때는 그 안만 (듣는 함수는 page에 → 다른 화면으로 가면 같이 사라짐)
  main.innerHTML = '<div class="page au-page"></div>';
  const page = main.firstElementChild;
  function draw() {
    page.innerHTML = `
      <h1 class="title">소리</h1>
      <div class="meta"><span>파일 ${data.files}개 · ${size(data.bytes)}</span><span class="dot"></span><span>이번 달 Azure ${(data.usage?.chars || 0).toLocaleString()}자</span>
        <span class="sp"></span><button class="btn" data-a="open">폴더 열기</button></div>
      <div class="au-tools">
        <div class="chips">${FILTERS.map(([k, t]) => `<button class="chip ${ui.filter === k ? 'on' : ''}" data-a="filter" data-f="${k}">${t}</button>`).join('')}</div>
        <span class="sp"></span>
        <label class="chk"><input type="checkbox" data-a="all" /> 모두 선택</label>
      </div>
      <div class="au-head"><span></span><span></span><span>문장</span>${VOICES.map(([, t]) => `<span>${t}</span>`).join('')}</div>
      <div id="au-list">${rowsHTML()}</div>
      <div class="au-bar">${barHTML()}</div>`;
  }
  const redrawList = () => { $('#au-list', page).innerHTML = rowsHTML(); $('.au-bar', page).innerHTML = barHTML(); };
  const findS = (id) => data.sentences.find((s) => s.id === id);
  const reload = async () => { data = await api('GET', '/api/audio'); if (!ctx.stale()) draw(); };

  async function makeMany(v, btn) {
    if (ui.job) { ui.job.stop = true; return; }
    const list = [...ui.sel].map(findS).filter((s) => s && (!s.audio[v] || s.audio[v].changed));
    if (!list.length) { toast('고른 문장은 이미 소리가 있어요'); return; }
    const chars = list.reduce((n, s) => n + s.hi.trim().length, 0);
    if (!confirm(`${list.length}문장 · ${chars.toLocaleString()}자를 ${v === 'f' ? '여성' : '남성'} 음성으로 만들어요. (Azure 요금은 글자 수만큼)`)) return;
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

  draw();
  page.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-a]');
    if (!b || b.tagName === 'INPUT') return;
    const a = b.dataset.a, row = b.closest('.au-row'), s = row && findS(Number(row.dataset.id));
    if (a === 'play' && s) playFile(url(s, b.dataset.v), { key: `au${s.id}${b.dataset.v}`, onState: (st) => b.classList.toggle('playing', st === 'playing') }).catch(() => {});
    if (a === 'open') api('POST', '/api/audio/open').catch(() => {});
    if (a === 'filter') { ui.filter = b.dataset.f; $$('[data-a="filter"]', page).forEach((x) => x.classList.toggle('on', x === b)); redrawList(); }
    if (a === 'clear') { ui.sel.clear(); redrawList(); }
    if (a === 'make') makeMany(b.dataset.v, b);
    if (a === 'del') {
      const n = [...ui.sel].filter((id) => VOICES.some(([v]) => findS(id)?.audio[v])).length;
      if (!n) { toast('고른 문장에 소리 파일이 없어요'); return; }
      if (!confirm(`${n}문장의 소리 파일(여성·남성)을 지울까요?`)) return;
      stopSpeak();
      try { await api('DELETE', '/api/audio', { items: [...ui.sel].map((id) => ({ id })) }); ui.sel.clear(); await reload(); } catch {}
    }
  });
  page.addEventListener('change', (e) => {
    const c = e.target, a = c.dataset.a;
    if (a === 'one') { const id = Number(c.closest('.au-row').dataset.id); c.checked ? ui.sel.add(id) : ui.sel.delete(id); }
    if (a === 'day') for (const s of shown().filter((x) => x.date === c.dataset.date)) c.checked ? ui.sel.add(s.id) : ui.sel.delete(s.id);
    if (a === 'all') for (const s of shown()) c.checked ? ui.sel.add(s.id) : ui.sel.delete(s.id);
    if (a) redrawList();
  });
}
