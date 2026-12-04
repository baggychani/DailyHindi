// TTS 파일 관리 화면 (설정 > AI 및 음성 > TTS > 파일 관리, #/settings/ai/tts/files): 모든 문장의 TTS 파일을 날짜별로 보고, 골라서 한 번에 만들기, 폴더 열기
// 파일 칸은 음성 자리마다 고정 열 (남성 · 여성 · Google 순, 남성 먼저) → 같은 음성끼리 세로로 줄이 맞음. 쓰는 자리만 열로
// 만들기는 설정의 기본 음성으로 (아래 막대에 그 음성 이름 → 누르면 설정). 이미 그 음성 파일이 있는 문장은 건너뜀,
//   고른 문장 중 만들 것은 그 열에 점선 자리로 미리 보임. 요금이 나가므로 먼저 글자 수를 보여 주고 확인
// 지우기는 아래 막대의 ⋯ 메뉴 안에만 + 한 번 더 묻고 + 서버 휴지통으로 (알림의 되돌리기로 살림)
// 고른 것·필터는 언어마다 기억 (설정에 다녀와도 그대로)
// 제목 옆 언어(옅고 작게): 내 언어가 둘 이상이면 눌러서 그 언어의 TTS 파일 화면으로 (언어마다 파일 수)
import { $, $$, ask } from './dom.js';
import { esc, fmtDate } from './shared.js';
import { titleLangHTML, bindTitleLang } from './langmenu.js';
import { playFile, stopSpeak, needsVoiceFile } from './tts.js';

const SLOTS = [['m', 'Azure 남성'], ['f', 'Azure 여성'], ['g', 'Google 번역']]; // m·f: Azure, g: Google 번역
const FILTERS = [['all', '전체'], ['none', 'TTS 없음'], ['changed', '문장 바뀜']];
// 날짜 화면 스피커와 같은 그림
const SPK = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path class="spk-b" d="M2.6 6.1v3.8h2.5l3.3 2.8V3.3L5.1 6.1z"/><path class="spk-w" d="M10.7 6a2.9 2.9 0 0 1 0 4M12.5 4.3a5.4 5.4 0 0 1 0 7.4"/></svg>';
const DOTS = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="3.5" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="12.5" cy="8" r="1.3"/></svg>';
const DL = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M8 2.5v7.5M4.8 7 8 10.2 11.2 7M3 13.2h10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// TTS 생성 버튼 (날짜 화면 머리의 것과 같은 그림)
const MAKE_IC = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2.6 6.1v3.8h2.5l3.3 2.8V3.3L5.1 6.1z" fill="currentColor"/><path d="M10.7 6a2.9 2.9 0 0 1 0 4M12.5 4.3a5.4 5.4 0 0 1 0 7.4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
const GO = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="m6 3.8 4.2 4.2L6 12.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const TRASH = 'M2.8 4.5h10.4M6.3 4.5V3h3.4v1.5M4.2 4.5l.6 8.5h6.4l.6-8.5M6.8 7v3.8M9.2 7v3.8';
const size = (b) => (b < 1024 * 1024 ? `${Math.max(b ? 1 : 0, Math.round(b / 1024))}KB` : `${(b / 1024 / 1024).toFixed(1)}MB`);
let undo = null, undoBound = false;
const shortName = (id) => String(id || '').replace(/^[a-z]{2,3}-[A-Z]{2}-/, '').replace(/Neural$/, '');
const kept = new Map(); // 언어 → { filter, sel } (다른 화면에 다녀와도 고른 것 유지)

/** ctx: { api, toast, L, stale } */
export async function renderAudioPage(main, ctx) {
  const { api, toast, L } = ctx;
  if (!kept.has(L.id)) kept.set(L.id, { filter: 'all', sel: new Set() });
  const ui = { ...kept.get(L.id), job: null };
  const remember = () => kept.set(L.id, { filter: ui.filter, sel: ui.sel });
  let data = await api('GET', '/api/audio');
  if (ctx.stale()) return;

  const url = (s, v) => `/api/audio/${s.id}/${v}?lang=${L.id}&v=${encodeURIComponent(s.audio[v].at || '')}`;
  const changed = (s) => SLOTS.some(([v]) => s.audio[v]?.changed);
  const shown = () => data.sentences.filter((s) => s.hi.trim() && (ui.filter === 'all' || (ui.filter === 'none' ? SLOTS.every(([v]) => !s.audio[v]) : changed(s))));
  const voicesOf = (s) => SLOTS.filter(([v]) => s.audio[v]);
  // 열: 만들 자리 + 파일이 하나라도 있는 자리 (남성 · 여성 · Google 순)
  const cols = () => SLOTS.filter(([v]) => v === data.make || data.sentences.some((s) => s.audio[v]));
  /** 지금 음성: { name: 짧은 이름, full: 엔진·성별까지 } */
  const makeWho = () => {
    const v = data.make;
    if (!v) return null;
    if (v === 'g') return { name: 'Google 번역', full: 'Google 번역' };
    const name = shortName(data.voices?.[v]);
    return { name, full: `Azure ${v === 'm' ? '남성' : '여성'} 음성(${name})` };
  };
  const willMake = (s) => ui.sel.has(s.id) && needsVoiceFile(s, data.make);
  const toMake = () => [...ui.sel].map(findS).filter((s) => s && needsVoiceFile(s, data.make));

  function slotHTML(s, v, t) {
    const a = s.audio[v], will = v === data.make && willMake(s);
    if (!a) return will ? `<span class="au-slot au-ghost" title="${t} · 생성할 문장">${SPK}</span>` : '<span class="au-slot"></span>';
    return `<span class="au-slot"><button type="button" class="au-play${a.changed ? ' changed' : ''}${will ? ' will' : ''}" data-a="play" data-v="${v}" aria-label="${t} · ${esc(a.speaker)} 재생" title="${t} · ${esc(a.file)}${a.changed ? ' · 문장이 바뀜' : ''}">${SPK}<span>${esc(a.speaker)}</span></button></span>`;
  }
  function cell(s) {
    const voices = voicesOf(s), list = cols();
    const slots = list.length ? list.map(([v, t]) => slotHTML(s, v, t)).join('') : '';
    const none = !voices.length && !(data.make && willMake(s)) ? '<span class="au-none">—</span>' : '';
    if (!voices.length) return `<div class="au-slots">${none || slots}</div><div class="au-download"></div>`;
    const label = 'TTS 파일 받기', attrs = `class="au-dl" title="${label}" aria-label="${s.pos}번 문장 ${label}"`;
    const download = voices.length === 1
      ? `<a ${attrs} href="${url(s, voices[0][0])}&dl=1">${DL}</a>`
      : `<button type="button" ${attrs} data-a="downloads" aria-expanded="false">${DL}</button>`;
    return `<div class="au-slots">${slots}</div><div class="au-download">${download}</div>`;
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
  // 아래 막대: 고른 게 있을 때만. [TTS 생성 N] 옆에 만들 음성 이름 (누르면 설정 TTS로)
  function barHTML() {
    const n = ui.sel.size;
    if (!n && !ui.job) return '';
    const who = makeWho();
    let make = '';
    if (ui.job) make = `<button class="btn primary" data-a="make">멈춤 ${ui.job.done}/${ui.job.total}</button>`;
    else if (who) {
      const need = toMake().length;
      make = need
        ? `<button class="btn primary" data-a="make">${MAKE_IC}TTS 생성 ${need}</button>`
        : `<button class="btn primary" data-a="make" aria-disabled="true" title="고른 문장은 모두 ${esc(who.name)} TTS가 있어요">${MAKE_IC}TTS 생성 0</button>`;
      make += `<a class="au-voice" href="#/settings/ai/tts" title="${esc(who.full)} · TTS 설정">${esc(who.name)}${GO}</a>`;
    }
    return `<span class="au-n">${n}문장 선택</span>${make}`
      + '<span class="sp"></span><button class="btn ghost" data-a="clear">선택 해제</button>'
      + `<span class="au-more"><button class="btn ghost au-morebtn" data-a="more" title="더 보기" aria-label="더 보기" aria-expanded="false">${DOTS}</button></span>`;
  }
  // 화면은 page 하나, 다시 그릴 때는 그 안만 (듣는 함수는 page에 → 다른 화면으로 가면 같이 사라짐)
  main.innerHTML = '<div class="page au-page"></div>';
  main.scrollTop = 0;
  const page = main.firstElementChild;
  let menu = null;
  function draw() {
    closeMenu();
    const list = shown();
    const who = data.make === 'g' ? '<span>Google 번역</span>'
      : data.make ? `<span>Azure · 이번 달 ${(data.usage?.chars || 0).toLocaleString()}자</span>`
      : `<a href="#/settings/ai/tts">${data.provider === 'azure' ? 'Azure 연결' : 'TTS 엔진 고르기'}</a>`;
    page.innerHTML = `
      <nav class="crumb" aria-label="현재 위치"><a href="#/settings">설정</a> › <a href="#/settings/ai">AI 및 음성</a> › <a href="#/settings/ai/tts">TTS</a></nav>
      <h1 class="title tl-title">TTS 파일${titleLangHTML(L, data.mine)}</h1>
      <div class="meta"><span>파일 ${data.files}개 · ${size(data.bytes)}</span><span class="dot"></span>${who}
        <span class="sp"></span><button class="btn" data-a="open">폴더 열기</button></div>
      <div class="au-filters" role="group" aria-label="TTS 파일 필터">
        ${FILTERS.map(([k, t]) => `<button type="button" data-a="filter" data-f="${k}" aria-pressed="${ui.filter === k}">${t}</button>`).join('')}
      </div>
      <div class="au-list" style="--cols:${Math.max(1, cols().length)}">
        <div class="au-head"><input class="au-check" type="checkbox" data-a="all" aria-label="표시된 문장 모두 선택" title="표시된 문장 모두 선택" /><span></span><span>문장</span><span>파일</span></div>
        <div id="au-list">${rowsHTML(list)}</div>
      </div>
      <div class="au-bar" hidden></div>`;
    bindTitleLang(page, { L, mine: data.mine || [], hash: '#/settings/ai/tts/files', beforeSwitch: () => { if (ui.job) ui.job.stop = true; } });
    syncSelection(list);
  }
  function drawBar() {
    closeMenu();
    const bar = $('.au-bar', page);
    bar.innerHTML = barHTML();
    bar.hidden = !ui.sel.size && !ui.job;
  }
  /** 고른 것이 바뀜: 체크 상자 + 만들 자리(점선) + 아래 막대 */
  function syncSelection(list = shown()) {
    remember();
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
    for (const row of $$('.au-row', page)) {
      const id = Number(row.dataset.id);
      $('[data-a="one"]', row).checked = ui.sel.has(id);
      if (data.make) redrawCell(row, findS(id));
    }
    for (const el of $$('[data-a="day"]', page)) {
      const d = days.get(el.dataset.date);
      setCheck(el, d.total, d.checked);
    }
    setCheck($('[data-a="all"]', page), list.length, n);
    drawBar();
  }
  function redrawCell(row, s) {
    const c = row && s && $('.au-c', row);
    if (!c || c.querySelector('.playing')) return; // 재생 중 표시는 그대로
    const html = cell(s);
    if (c.innerHTML !== html) c.innerHTML = html;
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
  const reload = async () => {
    data = await api('GET', '/api/audio');
    if (ctx.stale()) return;
    const have = new Set(data.sentences.map((s) => s.id));
    for (const id of [...ui.sel]) if (!have.has(id)) ui.sel.delete(id); // 지워진 문장
    draw();
  };

  async function makeMany() {
    if (ui.job) { ui.job.stop = true; return; }
    const v = data.make, who = makeWho();
    if (!v) return;
    const list = toMake();
    if (!list.length) { toast(`고른 문장은 모두 ${esc(who.name)} TTS가 있어요`); return; }
    const chars = list.reduce((n, s) => n + s.hi.trim().length, 0);
    const skip = ui.sel.size - list.length;
    if (!(await ask(`${list.length}문장 TTS를 생성할까요?`, { sub: `${who.full} · ${chars.toLocaleString()}자${skip ? `\n이미 있는 ${skip}문장은 그대로 둬요.` : ''}`, ok: '생성' }))) return;
    const job = (ui.job = { stop: false, done: 0, total: list.length });
    drawBar();
    try {
      for (const s of list) {
        if (job.stop || ctx.stale()) break;
        const row = $(`.au-row[data-id="${s.id}"]`, page);
        row?.classList.add('busy');
        try { const r = await api('POST', `/api/audio/${s.id}`, { voice: v }); s.audio = r.audio; data.usage = r.usage; }
        catch { row?.classList.remove('busy'); break; }
        job.done++;
        row?.classList.remove('busy');
        redrawCell(row, s); // 만든 문장은 바로 그 열에
        const b = $('[data-a="make"]', page);
        if (b) b.textContent = `멈춤 ${job.done}/${job.total}`;
      }
    } finally {
      ui.job = null;
      if (!ctx.stale()) { await reload(); if (job.done) toast(`TTS ${job.done}개를 만들었어요`); }
    }
  }
  async function delMany() {
    const files = [...ui.sel].flatMap((id) => SLOTS.map(([v]) => findS(id)?.audio[v]).filter(Boolean));
    if (!files.length) { toast('고른 문장에 TTS 파일이 없어요'); return; }
    const sents = [...ui.sel].filter((id) => SLOTS.some(([v]) => findS(id)?.audio[v])).length;
    const az = files.filter((a) => a.speaker !== 'Google').length, gg = files.length - az;
    const what = [az && `Azure로 만든 TTS 파일 ${az}개`, gg && `Google 번역으로 만든 TTS 파일 ${gg}개`].filter(Boolean).join(', ');
    if (!(await ask(`${what}(${sents}문장)를 지울까요?`, { ok: '삭제', danger: true }))) return;
    stopSpeak();
    try {
      const r = await api('DELETE', '/api/audio', { items: [...ui.sel].map((id) => ({ id })) });
      if (!r.error) ui.sel.clear();
      await reload();
      if (r.undo) offerUndo(r.undo, r.n, r.error);
    } catch { await reload().catch(() => {}); }
  }
  // 되돌리기: 알림(#toast)은 화면 공용이라 듣는 함수는 한 번만, 마지막에 지운 묶음만
  function offerUndo(id, n, error) {
    undo = { id, api, toast, after: () => { if (!ctx.stale()) reload(); } };
    toast(`${error ? `${esc(error)} ` : ''}TTS 파일 ${n}개를 지웠어요 <a data-au-undo>되돌리기</a>`, 10000);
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
    if (a === 'make' && b.getAttribute('aria-disabled') !== 'true') makeMany();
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
