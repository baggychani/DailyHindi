// 동의한 개발실 탭에서만, 미리 지정한 동작의 첫 도달 시각만 기록한다.
const labels = { language: '언어 선택', example: '예문 넣기', sentence: '문장 저장', word: '단어 열기', star: '즐겨찾기 추가', guide: '안내 종료', book: '내 교재 열기', goal: '하루 목표 달성' };
const key = 'dl-ux-test';
export function recordStep(session, step, now) {
  if (!session?.active || !Object.hasOwn(labels, step) || Object.hasOwn(session.times, step)) return false;
  session.times[step] = Math.max(0, Math.round((now - session.start) / 1000));
  return true;
}
export function uxTools(root, bar) {
  let session;
  try { session = JSON.parse(sessionStorage.getItem(key)); } catch {}
  const badge = document.createElement('button');
  bar.append(badge);
  root.insertAdjacentHTML('beforeend', `<section id="ux-test"><h2>사용 흐름 확인</h2>
    <p>직접 동의하고 시작하면 이 탭에서 각 기능을 처음 쓸 때까지 걸린 시간만 기록해요. 문장·별명·질문은 수집하거나 전송하지 않아요. 창을 닫으면 사라져요.</p>
    <button>동의하고 기록 시작</button> <button>기록 지우기</button>
    <dl></dl><p role="status"></p></section>`);
  const section = root.querySelector('#ux-test');
  const [toggle, remove] = section.querySelectorAll('button');
  function draw() {
    badge.hidden = !session?.active;
    badge.textContent = '기록 중 · 중지';
    toggle.textContent = session?.active ? '기록 중지' : '동의하고 기록 시작';
    toggle.disabled = !!session && !session.active;
    remove.hidden = !session;
    section.querySelector('dl').innerHTML = session ? Object.entries(labels).map(([id, name]) =>
      `<dt>${name}</dt><dd>${Object.hasOwn(session.times, id) ? Number(session.times[id]) + '초' : '—'}</dd>`).join('') : '';
    section.querySelector('[role=status]').textContent = session && !session.active ? '새로 시작하려면 기록을 지우세요.' : '';
  }
  function persist() {
    draw();
    try { if (session) sessionStorage.setItem(key, JSON.stringify(session)); else sessionStorage.removeItem(key); }
    catch { section.querySelector('[role=status]').textContent = '현재 페이지에서만 기록돼요. 새로고침하면 사라져요.'; }
  }
  document.addEventListener('study-step', e => { if (recordStep(session, e.detail, Date.now())) persist(); });
  badge.onclick = () => { session.active = false; persist(); };
  toggle.onclick = () => {
    if (session?.active) return badge.click();
    session = { active: true, start: Date.now(), times: {} };
    persist();
  };
  remove.onclick = () => { session = null; persist(); };
  draw();
}
