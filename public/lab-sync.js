// 개발실 > 기기 연동: Google Drive 대신 연습 드라이브(sandbox/drive), 두 번째 컴퓨터는 개발실 컴퓨터 B(5181)
import * as BOOT from './boot.js';
import { openSyncModal } from './sync.js';

export function syncTools({ get, headers, withSavedNotes, panel, error }) {
  const root = get('#lab-sync');
  root.innerHTML = `<section><h2>기기 연동 연습</h2>
    <p>Google Drive 대신 연습 드라이브(sandbox/drive)에 연결해요. 컴퓨터 B는 기록이 따로인 두 번째 개발실이에요.</p>
    <p id="lab-sync-state"></p>
    <button class="lab-primary" id="lab-sync-open">연동 창 열기</button>
    ${BOOT.LAB_PC || BOOT.STAGE ? '' : '<button id="lab-pcb">컴퓨터 B 열기</button>'}
    <p role="status" id="lab-sync-msg"></p>
    <ol><li>여기서 연동 창 → 연습 드라이브 연결</li>
      <li>컴퓨터 B에서도 연결 → 폴더 기록 쓰기</li>
      <li>한쪽에서 쓰는 동안 다른 쪽을 쓰면 사용 중 화면이 떠요. 창을 닫으면 바로 넘어가요.</li></ol>
  </section>
  <section><h2>연습 드라이브 비우기</h2>
    <p>파일은 sandbox/removed로 옮겨요. 이 컴퓨터의 연동을 먼저 끊으세요.</p>
    <button id="lab-drive">비우기…</button>
    <div id="lab-drive-confirm" hidden><b>연습 드라이브를 비울까요?</b>
      <div class="lab-row"><button id="lab-drive-no">취소</button><button id="lab-drive-yes">비우기</button></div></div>
  </section>`;
  const msg = get('#lab-sync-msg');
  const post = async (url, body) => {
    const r = await fetch(url, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
    if (!r.ok) throw Error(r.status < 500 ? await r.text() : '요청을 처리하지 못했어요.');
    return r.json();
  };
  get('#lab-sync-open').onclick = () => {
    panel.close();
    openSyncModal({ beforeSwitch: task => withSavedNotes(task) });
  };
  const pcb = get('#lab-pcb');
  if (pcb) pcb.onclick = async () => {
    pcb.disabled = true;
    msg.textContent = '';
    try { await post('/api/lab/pc-b'); msg.textContent = '컴퓨터 B 창을 여는 중이에요.'; }
    catch (e) { error.textContent = e.message; }
    finally { setTimeout(() => { pcb.disabled = false; }, 3000); } // 연달아 눌러 창이 여러 개 뜨지 않게
  };
  const ask = value => {
    get('#lab-drive').hidden = value;
    get('#lab-drive-confirm').hidden = !value;
    if (value) get('#lab-drive-no').focus();
  };
  get('#lab-drive').onclick = () => ask(true);
  get('#lab-drive-no').onclick = () => ask(false);
  get('#lab-drive-yes').onclick = async () => {
    msg.textContent = '';
    try { await post('/api/lab/drive/clear', { confirm: 'clear' }); msg.textContent = '연습 드라이브를 비웠어요.'; }
    catch (e) { error.textContent = e.message; }
    finally { ask(false); }
  };
  return {
    /** s: /api/lab 상태 (null이면 아직 모름) */
    ready(s) {
      get('#lab-sync-open').disabled = !s?.lang;
      get('#lab-sync-state').textContent = !s ? '' : !s.lang ? '먼저 언어를 고르세요.' : s.synced ? '연습 드라이브에 연결됨' : '이 컴퓨터에만 저장 중';
      get('#lab-drive').disabled = !!s?.synced;
    },
  };
}
