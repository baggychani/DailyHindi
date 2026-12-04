// TTS 파일 관리 화면 (설정 > TTS > 파일 관리, #/audio): 모든 문장의 TTS 파일을 날짜별로 보고, 골라서 한 번에 만들기, 폴더 열기
// 만들기는 설정의 "기본 음성"으로, 문장마다 하나씩 서버에 부탁 (진행 표시·멈춤). 요금이 나가므로 먼저 글자 수를 보여 주고 확인
// 지우기는 아래 막대의 ⋯ 메뉴 안에만 + 한 번 더 묻고 + 서버 휴지통으로 (알림의 되돌리기로 살림)
import { $, $$ } from './dom.js';
import { esc, fmtDate } from './shared.js';
import { playFile, stopSpeak, needsVoiceFile } from './tts.js';

const VOICES = [['m', '남성'], ['f', '여성'], ['g', 'Google 번역']]; // m·f: Azure, g: Google 번역
const FILTERS = [['all', '전체'], ['none', 'TTS 없음'], ['changed', '문장 바뀜']];
// 날짜 화면 스피커와 같은 그림
const SPK = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path class="spk-b" d="M2.6 6.1v3.8h2.5l3.3 2.8V3.3L5.1 6.1z"/><path class="spk-w" d="M10.7 6a2.9 2.9 0 0 1 0 4M12.5 4.3a5.4 5.4 0 0 1 0 7.4"/></svg>';
const DOTS = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="3.5" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="12.5" cy="8" r="1.3"/></svg>';
const DL = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M8 2.5v7.5M4.8 7 8 10.2 11.2 7M3 13.2h10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const TRASH = 'M2.8 4.5h10.4M6.3 4.5V3h3.4v1.5M4.2 4.5l.6 8.5h6.4l.6-8.5M6.8 7v3.8M9.2 7v3.8';
const size = (b) => (b < 1024 * 1024 ? `${Math.max(b ? 1 : 0, Math.round(b / 1024))}KB` : `${(b / 1024 / 1024).toFixed(1)}MB`);
let undo = null, undoBound = false;
const shortName = (id) => String(id || '').replace(/^[a-z]{2,3}-[A-Z]{2}-/, '').replace(/Neural$/, '');

/** ctx: { api, toast, L, stale } */
export async function renderAudioPage(main, ctx) {
  const { api, toast, L } = ctx;
  const ui = { filter: 'all', sel: new Set(), job: null };
  let data = await api('GET', '/api/audio');
  if (ctx.stale()) return;

  const url = (s, v) => `/api/audio/${s.id}/${v}?lang=${L.id}&v=${encodeURIComponent(s.audio[v].at || '')}`;
  const changed = (s) => VOICES.some(([v]) => s.audio[v]?.changed);
  const shown = () => data.sentences.filter((s) => s.hi.trim() && (ui.filter === 'all' || (ui.filter === 'none' ? VOICES.every(([v]) => !s.audio[v]) : changed(s))));
  const voicesOf = (s) => VOICES.filter(([v]) => s.audio[v]);

  function cell(s) {
    const voices = voicesOf(s);
    if (!voices.length) return '<span class="au-none">—</span>';
    const play = voices.map(([v, t]) => {
      const a = s.audio[v];
      return `<button type="button" class="au-play${a.changed ? ' changed' : ''}" data-a="play" data-v="${v}" aria-label="${t} · ${esc(a.speaker)} 재생" title="${t} · ${esc(a.file)}${a.changed ? ' · 문장이 바뀜' : ''}">${SPK}<span>${esc(a.speaker)}</span></button>`;
    }).join('');
    const label = 'TTS 파일 받기', attrs = `class="au-dl" title="${label}" aria-label="${s.pos}번 문장 ${label}"`;
    const download = voices.length === 1
      ? `<a ${attrs} href="${url(s, voices[0][0])}&dl=1">${DL}</a>`
      : `<button type="button" ${attrs} data-a="downloads" aria-expanded="false">${DL}</button>`;
    return `<div class="au-playlist">${play}</div><div class="au-download">${download}</div>`;
  }
  function rowsHTML(list) {
    if (!list.length) return `<div class="empty">${ui.filter === 'all' ? '아직 문장이 없어요.' : '해당하는 문장이 없어요.'}</div>`;
    let html = '', date = '';
    for (const s of list) {
      if (s.date !== date) {
        date = s.date;
        html += `<div class="au-day"><input class="au-check" id="au-day-${date}" type="checkbox" data-a="day" data-date="${date}" aria-label="${fmtDate(date, 'short')} 문장 모두 선택" />
          <label for="au-day-${date}">${fmtDate(date, 'short')}</label><a href="#/day/${date}">열기</a></div>`;
      }
      html += `<div class="au-row" data-id="${s.id}">
        <input class="au-check" type="checkbox" data-a="one" aria-label="${s.pos}번 문장 선택" />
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
    if (!n && !ui.job) return '';
    const make = ui.job ? `멈춤 ${ui.job.done}/${ui.job.total}` : 'TTS 생성';
    return `<span class="au-n">${n}문장 선택</span>`
      + (data.make ? `<button class="btn primary" data-a="make">${make}</button>` : '')
      + '<span class="sp"></span><button class="btn ghost" data-a="clear">선택 해제</button>'
      + `<span class="au-more"><button class="btn ghost au-morebtn" data-a="more" title="더 보기" aria-label="더 보기" aria-expanded="false">${DOTS}</button></span>`;
  }
  // 화면은 page 하나, 다시 그릴 때는 그 안만 (듣는 함수는 page에 → 다른 화면으로 가면 같이 사라짐)
  main.innerHTML = '<div class="page au-page"></div>';
  const page = main.firstElementChild;
  let menu = null;
  function draw() {
    closeMenu();
    const list = shown();
    const who = !data.make ? '<a href="#/settings/tts">TTS 엔진 고르기</a>'
      : data.make === 'g' ? '<span>Google 번역</span>'
      : `<span>Azure · 이번 달 ${(data.usage?.chars || 0).toLocaleString()}자</span>`;
    page.innerHTML = `
      <div class="crumb"><a href="#/settings/tts">설정</a> › TTS</div>
      <h1 class="title">TTS 파일</h1>
      <div class="meta"><span>파일 ${data.files}개 · ${size(data.bytes)}</span><span class="dot"></span>${who}
        <span class="sp"></span><button class="btn" data-a="open">폴더 열기</button></div>
      <div class="au-filters" role="group" aria-label="TTS 파일 필터">
        ${FILTERS.map(([k, t]) => `<button type="button" data-a="filter" data-f="${k}" aria-pressed="${ui.filter === k}">${t}</button>`).join('')}
      </div>
      <div class="au-head"><input class="au-check" type="checkbox" data-a="all" aria-label="표시된 문장 모두 선택" title="표시된 문장 모두 선택" /><span></span><span>문장</span><span>파일</span></div>
      <div id="au-list">${rowsHTML(list)}</div>
      <div class="au-bar" hidden></div>`;
    syncSelection(list);
  }
  function drawBar() {
    closeMenu();
    const bar = $('.au-bar', page);
    bar.innerHTML = barHTML();
    bar.hidden = !ui.sel.size && !ui.job;
  }
  function syncSelection(list = shown()) {
    const days = new Map();
    let n = 0;
    for (const s of list) {
      if (!days.has(s.date)) days.set(s.date, { total: 0, checked: 0 });
      const d = days.get(s.date);
      d.total++;
      if (ui.sel.has(s.id)) { d.checked++; n++; }
    }
    const setCheck = (el, total, checked) => {
      el.disabled = total === 0;
      el.checked = total > 0 && total === checked;
      el.indeterminate = checked > 0 && checked < total;
    };
    for (const row of $$('.au-row', page)) $('[data-a="one"]', row).checked = ui.sel.has(Number(row.dataset.id));
    for (const el of $$('[data-a="day"]', page)) {
      const d = days.get(el.dataset.date);
      setCheck(el, d.total, d.checked);
    }
    setCheck($('[data-a="all"]', page), list.length, n);
    drawBar();
  }
  function redrawList() {
    const list = shown();
    $('#au-list', page).innerHTML = rowsHTML(list);
    syncSelection(list);
  }
  function closeMenu(focus = false) {
    if (!menu) return;
    const { button, panel } = menu;
    menu = null;
    button.setAttribute('aria-expanded', 'false');
    if (focus) button.focus();
    panel.remove();
  }
  function toggleMenu(button, content, kind) {
    if (menu?.button === button) return closeMenu(true);
    closeMenu();
    button.insertAdjacentHTML('afterend', `<div class="smenu au-menu ${kind}">${content}</div>`);
    menu = { button, panel: button.nextElementSibling };
    button.setAttribute('aria-expanded', 'true');
    $('a, button', menu.panel).focus();
  }
  const findS = (id) => data.sentences.find((s) => s.id === id);
  const reload = async () => { data = await api('GET', '/api/audio'); if (!ctx.stale()) draw(); };

  async function makeMany() {
    if (ui.job) { ui.job.stop = true; return; }
    const v = data.make;
    if (!v) return;
    const list = [...ui.sel].map(findS).filter((s) => s && needsVoiceFile(s, v));
    if (!list.length) { toast('고른 문장은 이미 TTS가 있어요'); return; }
    const chars = list.reduce((n, s) => n + s.hi.trim().length, 0);
    const who = v === 'g' ? 'Google 번역' : `Azure ${v === 'm' ? '남성' : '여성'} 음성(${shortName(data.voices?.[v])})`;
    if (!confirm(`${who}으로 ${list.length}문장 · ${chars.toLocaleString()}자를 만들어요.`)) return;
    const job = (ui.job = { stop: false, done: 0, total: list.length });
    try {
      for (const s of list) {
        if (job.stop || ctx.stale()) break;
        $('[data-a="make"]', page).textContent = `멈춤 ${job.done}/${job.total}`;
        try { const r = await api('POST', `/api/audio/${s.id}`, { voice: v }); s.audio = r.audio; data.usage = r.usage; } catch { break; }
        job.done++;
      }
    } finally {
      ui.job = null;
      if (!ctx.stale()) { drawBar(); await reload(); if (job.done) toast(`TTS ${job.done}개를 만들었어요`); }
    }
  }
  async function delMany() {
    const files = [...ui.sel].flatMap((id) => VOICES.map(([v]) => findS(id)?.audio[v]).filter(Boolean));
    if (!files.length) { toast('고른 문장에 TTS 파일이 없어요'); return; }
    const sents = [...ui.sel].filter((id) => VOICES.some(([v]) => findS(id)?.audio[v])).length;
    const az = files.filter((a) => a.speaker !== 'Google').length, gg = files.length - az;
    const what = [az && `Azure로 만든 TTS 파일 ${az}개`, gg && `Google 번역으로 만든 TTS 파일 ${gg}개`].filter(Boolean).join(', ');
    if (!confirm(`${what}(${sents}문장)를 지울까요?`)) return;
    stopSpeak();
    try {
      const r = await api('DELETE', '/api/audio', { items: [...ui.sel].map((id) => ({ id })) });
      ui.sel.clear();
      await reload();
      if (r.undo) offerUndo(r.undo, r.n);
    } catch {}
  }
  // 되돌리기: 알림(#toast)은 화면 공용이라 듣는 함수는 한 번만, 마지막에 지운 묶음만
  function offerUndo(id, n) {
    undo = { id, api, toast, after: () => { if (!ctx.stale()) reload(); } };
    toast(`TTS 파일 ${n}개를 지웠어요 <a data-au-undo>되돌리기</a>`, 10000);
    if (undoBound) return;
    undoBound = true;
    $('#toast').addEventListener('click', async (e) => {
      if (!e.target.closest('[data-au-undo]') || !undo) return;
      const u = undo;
      undo = null;
      try { const r = await u.api('POST', '/api/audio/restore', { undo: u.id }); u.toast(`되돌렸어요 · ${r.n}개`); u.after(); } catch {}
    });
  }

  draw();
  page.addEventListener('focusout', (e) => {
    if (menu && e.relatedTarget && !menu.button.contains(e.relatedTarget) && !menu.panel.contains(e.relatedTarget)) closeMenu();
  });
  page.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menu) { e.preventDefault(); closeMenu(true); }
  });
  page.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-a]');
    if (menu && !menu.button.contains(e.target) && !menu.panel.contains(e.target)) closeMenu();
    if (!b || b.tagName === 'INPUT') return;
    const a = b.dataset.a, row = b.closest('.au-row'), s = row && findS(Number(row.dataset.id));
    if (a === 'play' && s) playFile(url(s, b.dataset.v), { key: `au${s.id}${b.dataset.v}`, onState: (st) => b.classList.toggle('playing', st === 'playing'), info: { sid: s.id, date: s.date, n: s.pos, text: s.hi, from: 'audio' } }).catch(() => {});
    if (a === 'downloads' && s) {
      const links = voicesOf(s).map(([v, t]) => `<a data-a="download-file" href="${url(s, v)}&dl=1" title="${esc(s.audio[v].file)}">${DL}<span>${esc(v === 'g' ? t : `${s.audio[v].speaker} · ${t}`)}</span></a>`).join('');
      toggleMenu(b, links, 'au-download-menu');
    }
    if (a === 'download-file') setTimeout(() => { if (menu?.panel.contains(b)) closeMenu(true); }, 0);
    if (a === 'open') api('POST', '/api/audio/open').catch(() => {});
    if (a === 'filter' && ui.filter !== b.dataset.f) {
      ui.filter = b.dataset.f;
      $$('[data-a="filter"]', page).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      redrawList();
    }
    if (a === 'clear') { ui.sel.clear(); syncSelection(); }
    if (a === 'make') makeMany();
    if (a === 'more') toggleMenu(b, `<button class="danger" data-a="del"><svg class="mi" viewBox="0 0 16 16" aria-hidden="true"><path d="${TRASH}"/></svg>TTS 파일 지우기</button>`, 'au-delete-menu');
    if (a === 'del') { closeMenu(true); delMany(); }
  });
  page.addEventListener('change', (e) => {
    const c = e.target, a = c.dataset.a;
    if (a === 'one') { const id = Number(c.closest('.au-row').dataset.id); c.checked ? ui.sel.add(id) : ui.sel.delete(id); }
    if (a === 'day') for (const s of shown().filter((x) => x.date === c.dataset.date)) c.checked ? ui.sel.add(s.id) : ui.sel.delete(s.id);
    if (a === 'all') for (const s of shown()) c.checked ? ui.sel.add(s.id) : ui.sel.delete(s.id);
    if (a) syncSelection();
  });
}
