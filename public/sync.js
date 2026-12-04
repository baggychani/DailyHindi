// 기기 연동 화면: 프로필 상태 표시 · 설정 · 연동 창 · 다른 컴퓨터가 쓰는 중일 때 가림막
// 모양은 "백업 불러오기" 창(.modal.rs)과 같은 톤: 제목 + 짧은 설명 + 줄 목록 + 아래 버튼
import { esc, fmtDate } from './shared.js';
import * as BOOT from './boot.js';
import { LANGS } from './lang.js';
import { langPickHTML } from './langmenu.js';
import { safeReload } from './reload.js';
import { $ } from './dom.js';


// 선 아이콘 (currentColor)
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const I = {
  cloud: svg('<path d="M7 18.5h10.2a4.3 4.3 0 0 0 .6-8.56A6 6 0 0 0 6.3 9.2 4.66 4.66 0 0 0 7 18.5z"/>'),
  linked: svg('<path d="M6.5 19h11a4.5 4.5 0 0 0 .6-9 6.5 6.5 0 0 0-12.5-1.2A5.2 5.2 0 0 0 6.5 19Z"/><path d="m9 13 2 2 4-4"/>'),
  local: svg('<path d="M3 3 21 21M8.5 5.3A6.5 6.5 0 0 1 18.1 10a4.5 4.5 0 0 1 2.4 7.9M5.6 8.8A5.2 5.2 0 0 0 6.5 19H16"/>'),
  laptop: svg('<rect x="4.5" y="5.5" width="15" height="10" rx="1.6"/><path d="M2.5 18.5h19"/>'),
  warn: svg('<path d="M12 4.2 2.9 19.5h18.2z"/><path d="M12 10v4.2M12 16.9v.1"/>'),
};
const GDRIVE_DL = 'https://www.google.com/drive/download/';

export let sync = null;

// 지금 언어: 서버가 준 boot.js에서 (화면 속성은 이 파일을 읽을 때 아직 안 정해져 있어서 쓰면 안 됨)
const LANG = BOOT.BOOT_LANG;
const j = async (method, url, body) => {
  const r = await fetch(url, { method, headers: { ...BOOT.LAB_HEADERS, 'x-dh-lang': LANG, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (r.headers.get('x-dh-lang-changed')) { safeReload(); throw new Error('lang'); }
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  if (!r.ok) throw Object.assign(new Error(json?.message || text || '오류가 났어요'), { status: r.status, json });
  return json;
};

/** 동기화 폴더 → 서비스 이름 */
export const providerOf = (p = '') =>
  /[\\/]sandbox[\\/]drive([\\/]|$)/i.test(p) ? '연습 드라이브' // 개발실
  : /My Drive|내 드라이브|Google Drive/i.test(p) ? 'Google Drive' : /OneDrive/i.test(p) ? 'OneDrive' : /Dropbox/i.test(p) ? 'Dropbox' : '동기화 폴더';

export async function loadSync() {
  try { sync = await j('GET', '/api/sync'); } catch { sync = null; }
  const badge = $('#foot .sync-badge');
  if (badge) badge.outerHTML = syncBadgeHTML();
  const row = $('#set-sync');
  if (row) {
    $('.sync-summary', row).innerHTML = syncSummary();
    $('button', row).textContent = syncAction();
  }
  return sync;
}

function syncStatus() {
  if (!sync) return ['warn', '연동 상태를 확인할 수 없어요'];
  if (!sync.on) return ['local', '이 기기에만 저장'];
  const provider = providerOf(sync.dir);
  if (sync.state === 'missing') return ['warn', `${provider} 폴더를 찾을 수 없어요`];
  if (sync.conflicts?.length) return ['warn', `${provider} · 충돌 사본 확인 필요`];
  if (sync.state === 'waiting') return ['warn', `${provider} · 동기화 대기 중`];
  return ['linked', `${provider} 연동됨`];
}
export function syncBadgeHTML() {
  const [state, label] = syncStatus();
  return `<span class="sync-badge ${state}" role="img" title="${esc(label)}" aria-label="${esc(label)}">${I[state]}</span>`;
}
const syncSummary = () => `${syncBadgeHTML()}<span>${esc(syncStatus()[1])}</span>`;
const syncAction = () => !sync ? '다시 확인' : sync.on ? '연동 관리' : '기기 연동';
export function syncSettingsHTML() {
  return `<section class="set" id="set-sync"><h2>기기 연동</h2>
    <div class="sync-status"><div class="sync-summary">${syncSummary()}</div>
      <button type="button" class="btn">${syncAction()}</button></div></section>`;
}

const ago = (t) => {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  return s < 60 ? '방금' : s < 3600 ? `${Math.round(s / 60)}분 전` : `${Math.round(s / 3600)}시간 전`;
};
const sumRow = (label, x) => `
  <div class="rs-row"><span class="rs-k">${label}</span>
    <span class="rs-v">${x?.sentences
      ? `<b>${x.sentences}</b>문장 · ${x.days}일 <em>${fmtDate(x.first, 'short')} – ${fmtDate(x.last, 'short')}</em><br><small>단어 표시 ${x.words} · 화살표 ${x.links}</small>`
      : '<span class="sy-none">기록 없음</span>'}</span></div>`;

// ───────────────────────── 연동 창
/** hooks.beforeSwitch(task): 저장 대기 중인 메모를 먼저 보낸 뒤 task 실행 */
export async function openSyncModal(hooks = {}) {
  await loadSync();
  if (!sync) return;
  const wrap = document.createElement('div');
  wrap.className = 'overlay';
  wrap.innerHTML = '<div class="modal rs sy"></div>';
  document.body.appendChild(wrap);
  const box = $('.sy', wrap);
  let poll = null;
  const close = () => { clearInterval(poll); wrap.remove(); removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  addEventListener('keydown', onKey);
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
  box.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });

  const showErr = (e) => { const el = $('.sy-err', box); if (el) { el.textContent = e.message; el.hidden = false; } };
  const switchTo = async (task) => {
    try { await (hooks.beforeSwitch ? hooks.beforeSwitch(task) : task()); location.reload(); } catch (e) { showErr(e); }
  };

  // 1) 연결 전: 서비스 목록. Google Drive는 늘 맨 위 (없으면 "설치"), 설치하면 창을 연 채로 자동으로 "연결"로 바뀜
  const viewOff = () => {
    clearInterval(poll);
    const cands = sync.candidates || [];
    const g = cands.find((c) => c.kind === 'gdrive');
    const lab = cands.some((c) => c.kind === 'lab'); // 개발실: 연습 드라이브만 (설치·다른 폴더 없음)
    const rows = lab ? cands.map((c) => ({ ...c, act: 'connect' })) : [
      g ? { ...g, act: 'connect' } : { kind: 'gdrive', label: 'Google Drive', path: null, act: 'install' },
      ...cands.filter((c) => c.kind !== 'gdrive').map((c) => ({ ...c, act: 'connect' })),
    ];
    box.innerHTML = `
      <h2>기기 연동</h2>
      <p class="sub">노트북에서도 같은 기록을 이어서 써요.</p>
      <div class="sy-list">${rows.map((c, i) => `
        <div class="sy-row">
          <span class="sy-svc k-${c.kind}">${I.cloud}</span>
          <span class="sy-text"><span class="sy-name">${esc(c.label)}</span>
            <span class="sy-desc">${c.path ? esc(c.path) : '데스크톱 앱을 설치하면 바로 연결할 수 있어요'}</span></span>
          ${c.act === 'install' ? '<button class="btn" data-install>설치</button>' : `<button class="btn primary" data-i="${i}">연결</button>`}
        </div>`).join('')}
      </div>
      <p class="sy-err" hidden></p>
      <div class="sy-foot">${lab ? '' : '<button class="sy-link" data-pick>다른 폴더 고르기</button>'}<span class="sp"></span><button class="btn ghost" data-close>닫기</button></div>`;
    box.querySelectorAll('[data-i]').forEach((b) => b.addEventListener('click', () => viewPreview(rows[Number(b.dataset.i)])));
    $('[data-install]', box)?.addEventListener('click', () => window.open(GDRIVE_DL, '_blank'));
    $('[data-pick]', box)?.addEventListener('click', async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      try { const r = await j('POST', '/api/sync/pick'); if (r.path) viewPreview({ path: r.path, label: providerOf(r.path) }); } catch (x) { showErr(x); }
      b.disabled = false;
    });
    if (!g && !lab) poll = setInterval(async () => {
      await loadSync();
      if (sync?.candidates?.some((c) => c.kind === 'gdrive')) viewOff();
    }, 4000);
  };

  // 2) 고른 폴더: 폴더의 기록과 이 컴퓨터 기록을 나란히 보고 고름
  const viewPreview = async (c) => {
    clearInterval(poll);
    let pv;
    try { pv = await j('POST', '/api/sync/preview', { path: c.path }); } catch (e) { showErr(e); return; }
    const there = pv.there?.sentences > 0;
    box.innerHTML = `
      <h2>${esc(c.label || providerOf(c.path))}에 연결</h2>
      <p class="sub"><code class="sy-path">${esc(pv.target)}</code></p>
      ${sumRow('폴더 기록', pv.there)}
      ${sumRow('이 컴퓨터', pv.here)}
      <p class="rs-note">${there ? '나중에 연결하는 컴퓨터라면 <b>폴더 기록 쓰기</b>를 고르세요. ' : ''}바뀌는 쪽 기록은 <code>data/backups</code>에 보관해요.</p>
      <p class="sy-err" hidden></p>
      <div class="sy-foot">
        <button class="btn ghost" data-back>뒤로</button><span class="sp"></span>
        ${there ? '<button class="btn ghost" data-use="here">이 컴퓨터 기록으로 덮기</button><button class="btn primary" data-use="there">폴더 기록 쓰기</button>'
          : '<button class="btn primary" data-use="here">이 컴퓨터 기록 옮기기</button>'}
      </div>`;
    $('[data-back]', box).addEventListener('click', viewOff);
    box.querySelectorAll('[data-use]').forEach((b) => b.addEventListener('click', () => {
      // 폴더에 기록이 있는데 덮어쓰기: 한 번 더 확인
      if (b.dataset.use === 'here' && there && !b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '정말 덮어쓰기'; b.classList.replace('ghost', 'danger'); return; }
      box.querySelectorAll('button').forEach((x) => (x.disabled = true));
      b.textContent = '연결하는 중…';
      switchTo(() => j('POST', '/api/sync/connect', { path: c.path, use: b.dataset.use }));
    }));
  };

  // 3) 연결됨
  const viewOn = () => {
    const missing = sync.state === 'missing';
    box.innerHTML = `
      <h2><i class="sy-dot ${missing ? 'warn' : ''}"></i>${missing ? '동기화 폴더를 찾을 수 없어요' : `${esc(providerOf(sync.dir))} 연동됨`}</h2>
      <p class="sub"><code class="sy-path">${esc(sync.dir)}</code></p>
      <div class="rs-row"><span class="rs-k">쓰는 방식</span><span class="rs-v">한 번에 한 컴퓨터에서 써요.<br><small>앱을 닫거나 10분 동안 쓰지 않으면 다른 컴퓨터에서 바로 열려요.</small></span></div>
      ${sync.conflicts?.length ? `<p class="sy-warn"><b>충돌 사본이 있어요</b> · ${sync.conflicts.map(esc).join(', ')}<br>두 컴퓨터에서 동시에 고쳤을 수 있어요. 폴더를 열어 확인해 주세요.</p>` : ''}
      ${missing && providerOf(sync.dir) !== '연습 드라이브' ? '<p class="sy-warn">구글 드라이브 앱이 켜져 있고 로그인돼 있는지 확인해 주세요.</p>' : ''}
      <p class="sy-err" hidden></p>
      <div class="sy-foot">
        <button class="btn ghost danger-text" data-off>연결 끊기</button><span class="sp"></span>
        ${missing ? '' : '<button class="btn" data-open>폴더 열기</button>'}<button class="btn ghost" data-close>닫기</button>
      </div>`;
    $('[data-open]', box)?.addEventListener('click', () => j('POST', '/api/sync/open-folder').catch(showErr));
    $('[data-off]', box).addEventListener('click', (e) => {
      const b = e.currentTarget;
      if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '연결 끊기 · 확인'; b.classList.replace('ghost', 'danger'); b.classList.remove('danger-text'); return; }
      box.querySelectorAll('button').forEach((x) => (x.disabled = true));
      switchTo(() => j('POST', '/api/sync/disconnect'));
    });
  };

  (sync?.on ? viewOn : viewOff)();
}

// ───────────────────────── 가림막: 다른 컴퓨터가 쓰는 중 · 받는 중 · 폴더 없음 (닫을 수 없음, 3초마다 다시 확인)
let wall = null, wallTimer = null, wallSince = 0;

export function showSyncWall(info) {
  if (!info) return;
  if (info.state === 'reload') { safeReload(); return; }
  if (!wall) {
    wall = document.createElement('div');
    wall.className = 'sywall';
    document.body.appendChild(wall);
    wallSince = Date.now();
    wall.addEventListener('click', onWallClick);
    wallTimer = setInterval(checkWall, 3000);
  }
  renderWall(info);
}

export function previewSyncWall(state, finish) {
  if (!BOOT.LAB_HEADERS) return;
  const preview = document.createElement('div');
  preview.className = 'sywall';
  renderWall({ state, dir: 'Google Drive / 개발실', other: { name: '연습용 노트북', at: Date.now() } }, preview);
  preview.onclick = e => { if (e.target.closest('button')) finish(); };
  document.body.append(preview);
  return () => preview.remove();
}

function renderWall(info, target = wall) {
  const waitedLong = Date.now() - wallSince > 20000;
  const prov = esc(providerOf(info.dir));
  let icon = I.cloud, body;
  if (info.state === 'busy') {
    icon = I.laptop;
    body = `<h2>다른 컴퓨터에서 쓰는 중이에요</h2>
      <p><b>${esc(info.other?.name || '다른 컴퓨터')}</b>에서 앱을 닫으면 여기서 바로 열려요.</p>
      <div class="sy-live"><i></i>기다리는 중${info.other?.at ? ` · ${ago(info.other.at)} 확인` : ''}</div>
      <div class="sy-acts"><button class="btn" data-take>여기서 쓰기</button></div>
      <small class="sy-fine">그쪽에서 저장되지 않은 내용은 사라질 수 있어요</small>`;
  } else if (info.state === 'waiting') {
    body = `<h2>기록을 받는 중이에요</h2>
      <p>${prov}가 다른 컴퓨터의 변경을 내려받으면 바로 열려요.</p>
      <div class="sy-live"><i></i>동기화 기다리는 중</div>
      ${waitedLong ? '<div class="sy-acts"><button class="btn ghost" data-take>기다리지 않고 열기</button></div>' : ''}`;
  } else if (info.state === 'missing') {
    icon = I.warn;
    body = `<h2>동기화 폴더를 찾을 수 없어요</h2>
      <p>${prov} 앱이 켜져 있는지 확인해 주세요.</p>
      <p class="sy-wpath"><code class="sy-path">${esc(info.dir)}</code></p>
      <div class="sy-acts"><button class="btn primary" data-retry>다시 확인</button><button class="btn ghost" data-off>연결 끊기</button></div>`;
  } else if (info.state === 'broken') {
    icon = I.warn;
    body = `<h2>기록 파일을 열 수 없어요</h2>
      <p>파일이 손상됐을 수 있어요. 손상된 파일은 건드리지 않고 그대로 보관해요.</p>
      <div class="sy-rec">백업 찾는 중…</div>`;
    loadRecover();
  } else if (info.state === 'pick') {
    if (target.querySelector('.sy-pick')) return; // 주기적인 상태 확인 중에도 작성 중인 별명 보존
    // 처음 켬: 어느 언어도 기본이 아니라서 고르게 함 (언어 추가와 같은 줄). 고른 언어 하나만 메뉴에 들어감
    target.innerHTML = `<div class="sywall-card sy-pick">
      <h2>시작하기</h2>
      <label>별명 <small>선택</small><input maxlength="30" autocomplete="off"></label>
      <b>공부할 언어</b>
      <p role="alert"></p>
      ${langPickHTML(Object.values(LANGS))}</div>`;
    return;
  } else body = '<h2>여는 중…</h2>';
  target.innerHTML = `<div class="sywall-card"><span class="sy-big ${info.state === 'missing' || info.state === 'broken' ? 'warn' : ''}">${icon}</span>${body}</div>`;
}

/** 손상: 가장 최근의 정상 백업을 보여 주고 되돌리기 */
async function loadRecover() {
  let r = null;
  try { r = await j('GET', '/api/recover'); } catch {}
  const el = $('.sy-rec', wall);
  if (!el) return;
  if (!r?.backup) {
    el.outerHTML = `<p class="sy-wpath">되돌릴 백업이 없어요. <code class="sy-path">data/backups</code> 폴더를 확인해 주세요.</p>`;
    return;
  }
  const b = r.backup, s = b.summary;
  const when = new Date(b.at);
  el.outerHTML = `
    <div class="sy-bk"><b>${when.getMonth() + 1}월 ${when.getDate()}일 ${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')} 백업</b>
      <span>${s ? `${s.sentences}문장 · ${s.days}일${s.last ? ` · 마지막 ${fmtDate(s.last, 'short')}` : ''}` : ''}</span></div>
    <div class="sy-acts"><button class="btn primary" data-recover>이 백업으로 되돌리기</button></div>
    <small class="sy-fine">손상된 파일은 data/backups에 따로 남겨요</small>`;
  wallTimerPause = true;
}
let wallTimerPause = false;

async function checkWall() {
  if (wallTimerPause) return; // 복구 안내를 보는 중에는 다시 그리지 않음
  const r = await fetch('/api/days', { headers: { 'x-dh-lang': LANG } }).catch(() => null);
  if (!r) return;
  if (r.ok || r.headers.get('x-dh-lang-changed')) { safeReload(); return; }
  if (r.status === 423) { const { sync: s } = await r.json(); if (s.state === 'reload') safeReload(); else renderWall(s); }
}

async function onWallClick(e) {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.pick) {
    wall.querySelectorAll('button').forEach((x) => (x.disabled = true));
    try {
      await j('POST', '/api/lang', { lang: b.dataset.pick, first: true, nickname: wall.querySelector('input').value });
      document.dispatchEvent(new CustomEvent('study-step', { detail: 'language' }));
      clearInterval(wallTimer);
      location.reload();
    } catch (e) {
      wall.querySelector('[role=alert]').textContent = e.message;
      wall.querySelectorAll('button').forEach((x) => (x.disabled = false));
    }
    return;
  }
  if (b.hasAttribute('data-retry')) { b.disabled = true; await checkWall(); b.disabled = false; return; }
  if (b.hasAttribute('data-off') && !b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '이 컴퓨터의 예전 기록으로 열기'; return; }
  b.disabled = true;
  if (b.hasAttribute('data-recover')) {
    b.textContent = '되돌리는 중…';
    try { await j('POST', '/api/recover'); clearInterval(wallTimer); location.reload(); }
    catch (x) { b.disabled = false; b.textContent = '이 백업으로 되돌리기'; const f = $('.sy-fine', wall); if (f) f.textContent = x.message; }
    return;
  }
  try {
    await j('POST', b.hasAttribute('data-off') ? '/api/sync/disconnect' : '/api/sync/takeover');
    clearInterval(wallTimer);
    location.reload();
  } catch { b.disabled = false; }
}

/** 앱 창을 닫을 때: 사용 중 표시 내려놓기 (서버가 잠깐 뒤에 놓음 → 마지막 저장이 먼저 끝나게) */
export function releaseOnClose() {
  if (sync?.on) navigator.sendBeacon?.(`/api/sync/release?lang=${LANG}`);
}
