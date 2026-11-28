// 기기 연동 화면: 사이드바 상태 · 연동 창 · 다른 컴퓨터가 쓰는 중일 때 가림막
import { esc, fmtDate } from './shared.js';

const $ = (s, el = document) => el.querySelector(s);

// ── 아이콘 (선 아이콘, currentColor)
const I = {
  cloud: '<svg viewBox="0 0 24 24"><path d="M7 18.5h10.2a4.3 4.3 0 0 0 .6-8.56A6 6 0 0 0 6.3 9.2 4.66 4.66 0 0 0 7 18.5z"/></svg>',
  cloudOk: '<svg viewBox="0 0 24 24"><path d="M7 18.5h10.2a4.3 4.3 0 0 0 .6-8.56A6 6 0 0 0 6.3 9.2 4.66 4.66 0 0 0 7 18.5z"/><path d="m9.4 13.6 1.9 1.9 3.5-3.6"/></svg>',
  laptop: '<svg viewBox="0 0 24 24"><rect x="4.5" y="5.5" width="15" height="10" rx="1.6"/><path d="M2.5 18.5h19"/></svg>',
  folder: '<svg viewBox="0 0 24 24"><path d="M3.5 7.2c0-.94.76-1.7 1.7-1.7h3.9l2 2.2h7.7c.94 0 1.7.76 1.7 1.7v7.9c0 .94-.76 1.7-1.7 1.7H5.2c-.94 0-1.7-.76-1.7-1.7z"/></svg>',
  warn: '<svg viewBox="0 0 24 24"><path d="M12 4.2 2.9 19.5h18.2z"/><path d="M12 10v4.2M12 16.9v.1"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M14.5 6.5 9 12l5.5 5.5"/></svg>',
  chev: '<svg viewBox="0 0 24 24"><path d="M9.5 6.5 15 12l-5.5 5.5"/></svg>',
};

export let sync = null;

const j = async (method, url, body) => {
  const r = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  if (!r.ok) throw Object.assign(new Error(json?.message || text || '오류가 났어요'), { status: r.status, json });
  return json;
};

/** 동기화 폴더 이름 → 서비스 이름 */
export const providerOf = (p = '') =>
  /My Drive|내 드라이브|Google Drive/i.test(p) ? 'Google Drive' : /OneDrive/i.test(p) ? 'OneDrive' : /Dropbox/i.test(p) ? 'Dropbox' : '동기화 폴더';

export async function loadSync() {
  try { sync = await j('GET', '/api/sync'); } catch { sync = null; }
  return sync;
}

/** 사이드바 맨 아래 한 줄 */
export function syncChipHTML() {
  if (!sync) return '';
  const warn = sync.on && (sync.conflicts?.length || sync.state === 'missing');
  const label = sync.on ? providerOf(sync.dir) : '이 컴퓨터에만 저장';
  const title = sync.on ? `${sync.dir}${sync.conflicts?.length ? ' · 충돌 사본 있음' : ''}` : '기기 연동';
  return `<button class="sync-chip ${sync.on ? 'on' : ''} ${warn ? 'warn' : ''}" data-act="sync" title="${esc(title)}">
    ${sync.on ? I.cloudOk : I.laptop}<span>${esc(label)}</span>${sync.on ? '<i class="dot"></i>' : ''}</button>`;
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
  const wrap = document.createElement('div');
  wrap.className = 'overlay';
  wrap.innerHTML = '<div class="modal rs sy"></div>';
  document.body.appendChild(wrap);
  const box = $('.sy', wrap);
  const close = () => { wrap.remove(); removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  addEventListener('keydown', onKey);
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });

  const head = (icon, title, sub, cls = '') => `
    <div class="sy-head"><span class="sy-ic ${cls}">${icon}</span>
      <div><h2>${title}</h2><p class="sub">${sub}</p></div></div>`;
  const err = (e) => { const el = $('.sy-err', box); if (el) { el.textContent = e.message; el.hidden = false; } };
  const switchTo = async (task) => {
    try { await (hooks.beforeSwitch ? hooks.beforeSwitch(task) : task()); location.reload(); } catch (e) { err(e); }
  };

  const viewOff = () => {
    const cands = sync.candidates || [];
    const hasG = cands.some((c) => c.kind === 'gdrive');
    box.innerHTML = head(I.cloud, '기기 연동', '구글 드라이브 같은 동기화 폴더에 기록을 두면 노트북에서도 같은 기록을 이어서 써요.') + `
      <div class="sy-label">폴더 고르기</div>
      <div class="sy-opts">
        ${cands.map((c, i) => `<button class="sy-opt" data-i="${i}"><span class="sy-oi k-${c.kind}">${I.cloud}</span>
          <span class="sy-ot"><b>${esc(c.label)}</b><code>${esc(c.path)}</code></span>${I.chev}</button>`).join('')}
        <button class="sy-opt" data-pick><span class="sy-oi">${I.folder}</span><span class="sy-ot"><b>다른 폴더 고르기…</b></span>${I.chev}</button>
      </div>
      ${hasG ? '' : `<div class="sy-tip">구글 드라이브를 쓰려면 <b>Google Drive 데스크톱 앱</b>을 설치하고 로그인하세요. 설치하면 위 목록에 나타나요.
        <a data-dl>설치 페이지 열기</a></div>`}
      <p class="sy-err" hidden></p>
      <p class="rs-note">두 컴퓨터에서 동시에 쓰지는 않아요. 한쪽에서 쓰는 중이면 다른 쪽은 그쪽이 닫을 때까지 기다려요.</p>
      <div class="row"><span class="sp"></span><button class="btn ghost" data-close>닫기</button></div>`;
    box.querySelectorAll('[data-i]').forEach((b) => b.addEventListener('click', () => viewPreview(cands[Number(b.dataset.i)].path)));
    $('[data-pick]', box).addEventListener('click', async (e) => {
      const b = e.currentTarget;
      b.classList.add('busy');
      try { const r = await j('POST', '/api/sync/pick'); if (r.path) viewPreview(r.path); } catch (x) { err(x); } finally { b.classList.remove('busy'); }
    });
    $('[data-dl]', box)?.addEventListener('click', () => window.open('https://www.google.com/drive/download/', '_blank'));
  };

  const viewPreview = async (p) => {
    let pv;
    try { pv = await j('POST', '/api/sync/preview', { path: p }); } catch (e) { err(e); return; }
    const there = pv.there?.sentences > 0;
    box.innerHTML = head(I.cloud, '이 폴더에 연결할까요?', `<code class="sy-path">${esc(pv.target)}</code>`) +
      sumRow('폴더의 기록', pv.there) + sumRow('이 컴퓨터 기록', pv.here) + `
      ${there ? '<div class="sy-tip">노트북처럼 <b>두 번째로 연결하는 컴퓨터</b>라면 폴더의 기록을 쓰세요.</div>' : ''}
      <p class="sy-err" hidden></p>
      <p class="rs-note">바뀌는 쪽 기록은 지워지지 않고 <code>data/backups</code>에 보관해요.</p>
      <div class="row">
        <button class="btn ghost sy-back" data-back>${I.back}다른 폴더</button><span class="sp"></span>
        ${there ? `<button class="btn ghost" data-use="here">이 컴퓨터 기록으로 바꾸기</button><button class="btn primary" data-use="there">폴더의 기록 쓰기</button>`
          : '<button class="btn primary" data-use="here">이 컴퓨터 기록 옮기기</button>'}
      </div>`;
    $('[data-back]', box).addEventListener('click', viewOff);
    box.querySelectorAll('[data-use]').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.use === 'here' && there && !b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '폴더 기록을 덮어써요 · 계속'; b.classList.add('danger'); return; }
      box.querySelectorAll('button').forEach((x) => (x.disabled = true));
      b.textContent = '연결하는 중…';
      switchTo(() => j('POST', '/api/sync/connect', { path: p, use: b.dataset.use }));
    }));
  };

  const viewOn = () => {
    const prov = providerOf(sync.dir);
    const missing = sync.state === 'missing';
    box.innerHTML = head(missing ? I.warn : I.cloudOk, missing ? '동기화 폴더를 찾을 수 없어요' : `${esc(prov)}에 연결됨`,
      `<code class="sy-path">${esc(sync.dir)}</code>`, missing ? 'warn' : 'ok') + `
      <div class="rs-row"><span class="rs-k">이 컴퓨터</span><span class="rs-v">${esc(sync.me)}</span></div>
      <div class="rs-row"><span class="rs-k">방식</span><span class="rs-v">쓰는 동안은 이 컴퓨터만 고쳐요.<br><small>10분 동안 쓰지 않거나 앱을 닫으면 다른 컴퓨터에서 바로 열 수 있어요.</small></span></div>
      ${sync.conflicts?.length ? `<div class="sy-tip warn">${I.warn}<span>동기화 충돌 사본이 있어요: <b>${sync.conflicts.map(esc).join(', ')}</b><br>
        두 컴퓨터에서 동시에 고쳤을 수 있어요. 폴더를 열어 확인해 주세요.</span></div>` : ''}
      <p class="sy-err" hidden></p>
      <div class="row sy-foot">
        <button class="btn ghost danger-text" data-off>연결 끊기</button><span class="sp"></span>
        <button class="btn" data-open>${I.folder}폴더 열기</button><button class="btn ghost" data-close>닫기</button>
      </div>`;
    $('[data-open]', box).addEventListener('click', () => j('POST', '/api/sync/open-folder').catch(err));
    $('[data-off]', box).addEventListener('click', (e) => {
      const b = e.currentTarget;
      if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '이 컴퓨터에만 저장할까요? · 확인'; b.classList.add('danger'); return; }
      box.querySelectorAll('button').forEach((x) => (x.disabled = true));
      switchTo(() => j('POST', '/api/sync/disconnect'));
    });
  };

  box.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  (sync?.on ? viewOn : viewOff)();
}

// ───────────────────────── 가림막: 다른 컴퓨터가 쓰는 중 · 받는 중 · 폴더 없음
let wall = null, wallTimer = null, wallSince = 0;

export function showSyncWall(info) {
  if (!info) return;
  if (info.state === 'reload') { location.reload(); return; }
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

function renderWall(info) {
  const waitedLong = Date.now() - wallSince > 20000;
  let body;
  if (info.state === 'busy') {
    body = `<span class="sy-ic big">${I.laptop}</span>
      <h2>다른 컴퓨터에서 쓰는 중이에요</h2>
      <p><b class="sy-pc">${esc(info.other?.name || '다른 컴퓨터')}</b>에서 앱을 닫거나 10분 동안 쓰지 않으면 여기서 바로 열려요.</p>
      <div class="sy-live"><i></i>기다리는 중${info.other?.at ? ` · 마지막 신호 ${ago(info.other.at)}` : ''}</div>
      <div class="sy-acts"><button class="btn" data-take>여기서 쓰기</button></div>
      <small class="sy-fine">그쪽에서 아직 저장되지 않은 내용은 사라질 수 있어요.</small>`;
  } else if (info.state === 'waiting') {
    body = `<span class="sy-ic big spin">${I.cloud}</span>
      <h2>다른 컴퓨터의 기록을 받는 중이에요</h2>
      <p>${esc(providerOf(info.dir))}가 파일을 내려받으면 자동으로 열려요.</p>
      <div class="sy-live"><i></i>동기화 기다리는 중</div>
      ${waitedLong ? '<div class="sy-acts"><button class="btn ghost" data-take>기다리지 않고 열기</button></div><small class="sy-fine">아직 안 온 변경은 이 컴퓨터에 보이지 않아요.</small>' : ''}`;
  } else if (info.state === 'missing') {
    body = `<span class="sy-ic big warn">${I.warn}</span>
      <h2>동기화 폴더를 찾을 수 없어요</h2>
      <p><code class="sy-path">${esc(info.dir)}</code><br>${esc(providerOf(info.dir))} 앱이 켜져 있고 로그인돼 있는지 확인해 주세요.</p>
      <div class="sy-acts"><button class="btn primary" data-retry>다시 확인</button><button class="btn ghost" data-off>연결 끊고 이 컴퓨터 기록 쓰기</button></div>`;
  } else body = '<span class="sy-ic big spin">' + I.cloud + '</span><h2>여는 중…</h2>';
  wall.innerHTML = `<div class="sywall-card">${body}</div>`;
}

async function checkWall() {
  const r = await fetch('/api/days').catch(() => null);
  if (!r) return;
  if (r.ok) { location.reload(); return; }
  if (r.status === 423) { const { sync: s } = await r.json(); if (s.state === 'reload') location.reload(); else renderWall(s); }
}

async function onWallClick(e) {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.hasAttribute('data-retry')) { b.disabled = true; await checkWall(); b.disabled = false; return; }
  if (b.hasAttribute('data-off') && !b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '예전 기록으로 열어요 · 확인'; b.classList.add('danger'); return; }
  b.disabled = true;
  try {
    await j('POST', b.hasAttribute('data-off') ? '/api/sync/disconnect' : '/api/sync/takeover');
    clearInterval(wallTimer);
    location.reload();
  } catch { b.disabled = false; }
}

/** 앱 창을 닫을 때: 사용 중 표시 내려놓기 (서버가 잠깐 뒤에 놓음 → 마지막 저장이 먼저 끝나게) */
export function releaseOnClose() {
  if (sync?.on) navigator.sendBeacon?.('/api/sync/release');
}
