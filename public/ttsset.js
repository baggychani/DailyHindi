// 설정 > TTS: 엔진 고르기(Azure · Google 번역 · 브라우저) → 문장 TTS 파일은 이 엔진으로 만듦 (브라우저는 파일 없이 읽기만)
// 카드: 음성(남성·여성) · [Azure: 남성·여성 화자] · 속도 · 미리 듣기(입력창, 비우면 예문) · 캐시 지우기 · [Azure: 연결 끊기]
// Azure 연결: 지역·키 (서버가 음성 목록을 받아 보며 확인). 키는 서버로 한 번 보내고 끝 (화면에는 끝 4자리만). 서버는 금고로 암호화해 data/tts.json에
import { esc } from './shared.js';
import { loadTTS, speak, stopSpeak } from './tts.js';

const PORTAL = 'https://portal.azure.com/#create/Microsoft.CognitiveServicesSpeechServices';
// Azure Speech 지역 (포털 '키 및 엔드포인트'의 위치/지역 값)
const REGIONS = [
  ['아시아·태평양', ['koreacentral', 'japaneast', 'japanwest', 'eastasia', 'southeastasia', 'centralindia', 'jioindiawest', 'australiaeast']],
  ['미국', ['eastus', 'eastus2', 'centralus', 'northcentralus', 'southcentralus', 'westcentralus', 'westus', 'westus2', 'westus3']],
  ['유럽', ['westeurope', 'northeurope', 'uksouth', 'francecentral', 'germanywestcentral', 'italynorth', 'norwayeast', 'swedencentral', 'switzerlandnorth', 'switzerlandwest']],
  ['기타', ['canadacentral', 'brazilsouth', 'southafricanorth', 'uaenorth', 'qatarcentral']],
];
const regionOptions = (cur) => {
  const known = REGIONS.some(([, list]) => list.includes(cur));
  return (cur && !known ? `<option value="${esc(cur)}" selected>${esc(cur)}</option>` : '')
    + REGIONS.map(([g, list]) => `<optgroup label="${g}">${list.map((r) => `<option value="${r}" ${r === cur ? 'selected' : ''}>${r}</option>`).join('')}</optgroup>`).join('');
};
// 키 칸 자물쇠: 고리(.vk-sh)가 올라가 있으면 열림, 키 형식이 맞으면 내려와 잠김
const LOCK = '<svg class="vk-lock" viewBox="0 0 16 16" aria-hidden="true"><path class="vk-sh" d="M5.2 7V5.2a2.8 2.8 0 0 1 5.6 0V7"/><rect x="3.4" y="7" width="9.2" height="7" rx="1.6"/><path class="vk-hole" d="M8 9.6v1.8"/></svg>';
const KEY_OK = /^[A-Za-z0-9]{20,100}$/;
const sealedKey = (tail) => `<span class="vk sealed" data-ok>${LOCK}<code>•••• •••• •••• ${esc(tail)}</code><span class="vk-tag">암호화됨</span></span>`;
const MARK = '<svg class="tts-mark" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 6v4h2.6L8.5 13V3L5.1 6z" fill="currentColor"/><path d="M10.6 5.6a3.4 3.4 0 0 1 0 4.8M12.4 3.8a6 6 0 0 1 0 8.4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
const PLAY = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M5 3.2v9.6L12.6 8z" fill="currentColor"/></svg>';
const STOP = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="4" y="4" width="8" height="8" rx="1" fill="currentColor"/></svg>';
/** ? 도움말 (마우스를 올리면 말풍선) */
const tip = (t, left) => `<span class="qtip${left ? ' l' : ''}" data-tip="${esc(t)}" aria-label="${esc(t)}">?</span>`;
const ENGINES = [['azure', 'Azure', ''], ['google', 'Google 번역', ''], ['browser', '브라우저', '파일을 만들지 않고 읽기만 해요']];
const SLOTS = [['m', '남성'], ['f', '여성']];
const GENDER_OF = { f: 'Female', m: 'Male' };
const NO_GENDER = { google: 'Google 번역은 남성·여성을 고를 수 없어요', browser: '브라우저 음성은 남성·여성을 고를 수 없어요' };
const speed = (r) => `${(1 + r / 100).toFixed(1)}×`;
const mb = (b) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))}KB` : `${(b / 1024 / 1024).toFixed(1)}MB`);

export function ttsSettingsHTML() {
  return `<section class="set" id="set-tts">
    <h2>TTS</h2>
    <p class="set-sub">문장을 원어민 음성 파일로 만들어 이 컴퓨터에 저장해요.</p>
    <div class="seg tts-eng" role="group" aria-label="TTS 엔진">${ENGINES.map(([k, t, h]) => `<button data-eng="${k}">${t}${h ? tip(h) : ''}</button>`).join('')}</div>
    <div class="ai-card"></div>
  </section>`;
}

/** ctx: { api, L } — api는 app.js의 것(오류는 알림으로) */
export function bindTTSSettings(root, { api, L }) {
  const card = root.querySelector('#set-tts .ai-card'), seg = root.querySelector('#set-tts .tts-eng');
  if (!card) return;
  let cur = null; // 지금 상태 (미리 듣기·음성 바꾸기에 씀)
  const q = (s) => card.querySelector(s);
  const msg = (t) => { const m = q('.ai-msg'); if (m) { m.hidden = !t; m.textContent = t || ''; } };

  /** 엔진에 맞는 카드 */
  function draw(st, voices) {
    cur = st;
    seg.querySelectorAll('[data-eng]').forEach((b) => b.classList.toggle('on', b.dataset.eng === st.provider));
    if (st.provider === 'azure' && !st.azure.connected) return drawForm(st);
    drawOn(st, voices);
  }

  // 엔진 공통 줄: 음성(남성·여성) … 속도 · 미리 듣기
  const genderRow = (st) => {
    const az = st.provider === 'azure';
    return `<span class="ai-lab">음성${az ? '' : tip(NO_GENDER[st.provider], true)}</span>
      <div class="seg tts-g" role="group" aria-label="음성">${SLOTS.map(([vs, t]) =>
        `<button data-use="${vs}" class="${az && st.azure.use === vs ? 'on' : ''}" ${az ? '' : 'disabled'}>${t}</button>`).join('')}</div>`;
  };
  const rateRow = (st) => `<label class="ai-lab" for="tts-rate">속도</label>
    <select id="tts-rate" data-tts="rate">${st.rates.map((r) => `<option value="${r}" ${r === st.rate ? 'selected' : ''}>${speed(r)}</option>`).join('')}</select>`;
  const tryRow = () => `<label class="ai-lab" for="tts-try">미리 듣기</label>
    <div class="tts-try"><input id="tts-try" lang="${L.html}" placeholder="${esc(L.tts.sample)}" maxlength="300" spellcheck="false" autocomplete="off" /><button class="tts-play" data-tts="play" title="듣기" aria-label="듣기">${PLAY}</button></div>`;

  function drawOn(st, voices) {
    const a = st.azure, az = st.provider === 'azure';
    const cache = st.provider !== 'browser' && st.cache?.files
      ? `<button class="btn ghost" data-tts="cache">캐시 지우기 · ${mb(st.cache.bytes)}</button>` : '';
    card.innerHTML = `
      ${az ? `<div class="ai-who">${MARK}<div><b>Azure</b><span>${esc(a.region)} · 이번 달 ${(st.usage?.chars || 0).toLocaleString()}자</span></div></div>` : ''}
      <div class="ai-opts tts-opts">
        ${az ? `<span class="ai-lab">키</span>${sealedKey(a.keyTail)}` : ''}
        ${genderRow(st)}
        ${az ? SLOTS.map(([vs, label]) => `<label class="ai-lab" for="tts-voice-${vs}">${label} 화자</label>
          <select id="tts-voice-${vs}" data-tts="voice" data-slot="${vs}" disabled><option>불러오는 중…</option></select>`).join('') : ''}
        ${rateRow(st)}
        ${tryRow()}
      </div>
      <p class="ai-msg" hidden></p>
      ${cache || az ? `<div class="ai-links">${cache}<span class="sp"></span>${az ? '<button class="btn ghost danger-text" data-tts="off">연결 끊기</button>' : ''}</div>` : ''}`;
    q('#tts-try').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); q('[data-tts="play"]').click(); } });
    if (!az) return;
    // 자리마다 그 성별 음성만 (지금 고른 것이 목록에 없으면 맨 위에)
    const fill = (all) => {
      for (const [vs] of SLOTS) {
        const sel = q(`[data-tts="voice"][data-slot="${vs}"]`), now = a.voices?.[vs] || '';
        if (!sel) return;
        let list = all.filter((v) => v.gender === GENDER_OF[vs]);
        if (now && !list.some((v) => v.id === now)) list = [{ id: now, name: now.replace(/^[a-z]{2,3}-[A-Z]{2}-/, '').replace(/Neural$/, '') }, ...list];
        sel.innerHTML = list.map((v) => `<option value="${esc(v.id)}" ${v.id === now ? 'selected' : ''}>${esc(v.name)}</option>`).join('');
        sel.disabled = list.length < 2;
      }
    };
    if (voices) fill(voices);
    else fetch(`/api/tts/voices?lang=${encodeURIComponent(L.id)}`).then(async (r) => {
      if (!r.ok) throw new Error(await r.text());
      fill((await r.json()).voices);
    }).catch((e) => { fill([]); msg(e.message || '음성 목록을 불러오지 못했어요.'); });
  }

  function drawForm(st) {
    card.innerHTML = `
      <div class="ai-opts">
        <label class="ai-lab" for="tts-region">지역</label>
        <select id="tts-region">${regionOptions(st.azure.region || 'koreacentral')}</select>
        <label class="ai-lab" for="tts-key">키</label>
        <span class="vk">${LOCK}<input id="tts-key" type="password" autocomplete="off" spellcheck="false" data-1p-ignore data-lpignore="true" /></span>
      </div>
      <p class="ai-msg" hidden></p>
      <div class="ai-links"><a href="${PORTAL}" target="_blank" rel="noopener">키 받기</a><button class="btn primary" data-tts="connect">연결</button></div>`;
    const go = q('[data-tts="connect"]'), keyIn = q('#tts-key'), vk = keyIn.parentElement;
    // 키는 넣기(붙여넣기)만: 복사·잘라내기·끌어내기·오른쪽 메뉴 막음 (password 칸이라 화면에도 안 보임)
    for (const ev of ['copy', 'cut', 'dragstart', 'contextmenu']) keyIn.addEventListener(ev, (e) => e.preventDefault());
    keyIn.addEventListener('input', () => vk.toggleAttribute('data-ok', KEY_OK.test(keyIn.value.trim())));
    const submit = async () => {
      const region = q('#tts-region').value, key = keyIn.value.trim();
      if (!region || !key) { msg('지역과 키를 넣어 주세요.'); return; }
      go.disabled = true;
      go.textContent = '확인 중…';
      msg('');
      try {
        const r = await fetch('/api/tts/azure', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ region, key, lang: L.id }) });
        if (!r.ok) throw new Error((await r.text()) || '연결하지 못했어요.');
        const st2 = await r.json();
        keyIn.value = ''; // 화면에 남기지 않음
        await loadTTS(L.id);
        draw(st2, st2.voices);
      } catch (e) {
        msg(e.message);
        go.disabled = false;
        go.textContent = '연결';
      }
    };
    go.addEventListener('click', submit);
    card.querySelectorAll('input').forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); }));
  }

  const save = async (body) => {
    const st = await api('PUT', '/api/tts', { lang: L.id, ...body });
    await loadTTS(L.id);
    return st;
  };
  seg.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-eng]');
    if (!b || b.classList.contains('on')) return;
    stopSpeak();
    try { draw(await save({ provider: b.dataset.eng })); } catch {}
  });
  card.addEventListener('change', async (e) => {
    const t = e.target.dataset.tts;
    if (t === 'voice') await save({ azure: { voice: e.target.value, slot: e.target.dataset.slot } }).then((st) => { cur.azure = st.azure; }).catch(() => {});
    if (t === 'rate') await save({ rate: Number(e.target.value) }).then((st) => { cur.rate = st.rate; }).catch(() => {});
  });
  card.addEventListener('click', async (e) => {
    const u = e.target.closest('[data-use]');
    if (u && !u.disabled && !u.classList.contains('on')) {
      stopSpeak();
      try {
        const st = await save({ azure: { use: u.dataset.use } });
        cur.azure = st.azure;
        card.querySelectorAll('[data-use]').forEach((x) => x.classList.toggle('on', x === u));
      } catch {}
      return;
    }
    const b = e.target.closest('[data-tts]');
    const t = b?.dataset.tts;
    if (t === 'play') {
      const text = q('#tts-try')?.value.trim() || L.tts.sample;
      speak(text, {
        lang: L.id,
        provider: cur.provider,
        voice: cur.provider === 'azure' ? cur.azure.use : undefined,
        onState: (s, err) => {
          b.innerHTML = s === 'loading' || s === 'playing' ? STOP : PLAY;
          b.classList.toggle('busy', s === 'loading');
          if (s === 'error') msg(err?.message || '소리를 받지 못했어요.');
          else if (s !== 'idle') msg('');
        },
      }).catch(() => {});
    }
    if (t === 'cache') {
      try { await api('DELETE', '/api/tts/cache'); b.hidden = true; } catch {}
    }
    if (t === 'off') {
      stopSpeak();
      try { draw(await api('DELETE', `/api/tts/azure?lang=${encodeURIComponent(L.id)}`)); await loadTTS(L.id); } catch {}
    }
  });

  fetch(`/api/tts?lang=${encodeURIComponent(L.id)}`).then((r) => r.json()).then((st) => {
    if (!card.isConnected) return;
    draw(st);
  }).catch(() => { card.textContent = '불러오지 못했어요.'; });
}
