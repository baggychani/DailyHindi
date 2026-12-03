// 설정 > Azure TTS: 지역·키로 연결(서버가 음성 목록을 받아 보며 확인) → 음성·속도 고르기·미리 듣기·캐시 지우기·연결 끊기
// 키는 서버로 한 번 보내고 끝 (화면에는 끝 4자리만 다시 옴). 서버는 금고로 암호화해서 data/tts.json에 둠
import { esc } from './shared.js';
import { loadTTS, speak, stopSpeak } from './tts.js';

const PORTAL = 'https://portal.azure.com/#create/Microsoft.CognitiveServicesSpeechServices';
const REGIONS = ['koreacentral', 'japaneast', 'japanwest', 'eastasia', 'southeastasia', 'centralindia', 'eastus', 'westus2', 'westeurope', 'northeurope', 'uksouth'];
const MARK = '<svg class="tts-mark" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 6v4h2.6L8.5 13V3L5.1 6z" fill="currentColor"/><path d="M10.6 5.6a3.4 3.4 0 0 1 0 4.8M12.4 3.8a6 6 0 0 1 0 8.4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
const PLAY = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M5 3.2v9.6L12.6 8z" fill="currentColor"/></svg>';
const STOP = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="4" y="4" width="8" height="8" rx="1" fill="currentColor"/></svg>';
const GENDER = { Female: '여', Male: '남' };
const speed = (r) => `${(1 + r / 100).toFixed(1)}×`;
const mb = (b) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))}KB` : `${(b / 1024 / 1024).toFixed(1)}MB`);

export function ttsSettingsHTML() {
  return `<section class="set" id="set-tts">
    <h2>Azure TTS</h2>
    <div class="ai-card"></div>
  </section>`;
}

/** ctx: { api, L } — api는 app.js의 것(오류는 알림으로) */
export function bindTTSSettings(root, { api, L }) {
  const card = root.querySelector('#set-tts .ai-card');
  if (!card) return;
  const q = (s) => card.querySelector(s);
  const msg = (t) => { const m = q('.ai-msg'); if (m) { m.hidden = !t; m.textContent = t || ''; } };

  function drawForm(st) {
    card.innerHTML = `
      <div class="ai-opts">
        <label class="ai-lab" for="tts-region">지역</label>
        <input id="tts-region" list="tts-regions" value="${esc(st.azure.region || '')}" placeholder="koreacentral" autocomplete="off" spellcheck="false" />
        <datalist id="tts-regions">${REGIONS.map((r) => `<option value="${r}"></option>`).join('')}</datalist>
        <label class="ai-lab" for="tts-key">키</label>
        <input id="tts-key" type="password" autocomplete="off" spellcheck="false" />
      </div>
      <p class="ai-msg" hidden></p>
      <div class="ai-links"><a href="${PORTAL}" target="_blank" rel="noopener">키 받기</a><button class="btn primary" data-tts="connect">연결</button></div>`;
    const go = q('[data-tts="connect"]');
    const submit = async () => {
      const region = q('#tts-region').value.trim().toLowerCase(), key = q('#tts-key').value.trim();
      if (!region || !key) { msg('지역과 키를 넣어 주세요.'); return; }
      go.disabled = true;
      go.textContent = '확인 중…';
      msg('');
      try {
        const r = await fetch('/api/tts/azure', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ region, key, lang: L.id }) });
        if (!r.ok) throw new Error((await r.text()) || '연결하지 못했어요.');
        const st2 = await r.json();
        await loadTTS(L.id);
        drawOn(st2, st2.voices);
      } catch (e) {
        msg(e.message);
        go.disabled = false;
        go.textContent = '연결';
      }
    };
    go.addEventListener('click', submit);
    card.querySelectorAll('input').forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); }));
  }

  function drawOn(st, voices) {
    const a = st.azure;
    card.innerHTML = `
      <div class="ai-who">${MARK}<div><b>Azure</b><span>${esc(a.region)} · ••••${esc(a.keyTail)}</span></div></div>
      <div class="ai-opts">
        <label class="ai-lab" for="tts-voice">음성</label>
        <div class="tts-voice"><select id="tts-voice" data-tts="voice" disabled><option>불러오는 중…</option></select><button class="btn tts-play" data-tts="play" title="미리 듣기" aria-label="미리 듣기">${PLAY}</button></div>
        <label class="ai-lab" for="tts-rate">속도</label>
        <select id="tts-rate" data-tts="rate">${st.rates.map((r) => `<option value="${r}" ${r === st.rate ? 'selected' : ''}>${speed(r)}</option>`).join('')}</select>
      </div>
      <p class="ai-msg" hidden></p>
      <div class="ai-links"><button class="btn ghost" data-tts="cache" ${st.cache?.files ? '' : 'hidden'}>캐시 지우기 · ${mb(st.cache?.bytes || 0)}</button><span class="sp"></span><button class="btn ghost danger-text" data-tts="off">연결 끊기</button></div>`;
    const sel = q('[data-tts="voice"]');
    const fill = (list) => {
      if (!list.some((v) => v.id === a.voice)) list = [{ id: a.voice, name: a.voice, gender: '' }, ...list];
      sel.innerHTML = list.map((v) => `<option value="${esc(v.id)}" ${v.id === a.voice ? 'selected' : ''}>${esc(v.name)}${GENDER[v.gender] ? ` (${GENDER[v.gender]})` : ''}</option>`).join('');
      sel.disabled = false;
    };
    if (voices) fill(voices);
    else fetch(`/api/tts/voices?lang=${encodeURIComponent(L.id)}`).then(async (r) => {
      if (!r.ok) throw new Error(await r.text());
      fill((await r.json()).voices);
    }).catch((e) => { fill([]); msg(e.message || '음성 목록을 불러오지 못했어요.'); });
  }

  const save = async (body) => {
    const st = await api('PUT', '/api/tts', { lang: L.id, ...body });
    await loadTTS(L.id);
    return st;
  };
  card.addEventListener('change', async (e) => {
    const t = e.target.dataset.tts;
    if (t === 'voice') await save({ azure: { voice: e.target.value } }).catch(() => {});
    if (t === 'rate') await save({ rate: Number(e.target.value) }).catch(() => {});
  });
  card.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-tts]');
    const t = b?.dataset.tts;
    if (t === 'play') {
      speak(L.tts.sample, {
        lang: L.id,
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
      try { drawForm(await api('DELETE', `/api/tts/azure?lang=${encodeURIComponent(L.id)}`)); await loadTTS(L.id); } catch {}
    }
  });

  fetch(`/api/tts?lang=${encodeURIComponent(L.id)}`).then((r) => r.json()).then((st) => {
    if (!card.isConnected) return;
    st.azure.connected ? drawOn(st) : drawForm(st);
  }).catch(() => { card.textContent = '불러오지 못했어요.'; });
}
