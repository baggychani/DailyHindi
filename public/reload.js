// 저절로 하는 새로고침(언어가 바뀜·다른 컴퓨터가 고침 등)이 짧은 시간에 반복되면 멈춤.
// 상태가 꼬였을 때 화면이 무한히 새로 고쳐지며 망가지는 것을 막음. 사용자가 누른 새로고침은 해당 없음
const KEY = 'dl-auto-reloads';
const WINDOW = 15000, MAX = 3;

export function safeReload() {
  let t = [];
  try { t = JSON.parse(sessionStorage.getItem(KEY) || '[]'); } catch {}
  const now = Date.now();
  t = t.filter((x) => now - x < WINDOW);
  if (t.length >= MAX) { showStuck(); return false; }
  t.push(now);
  try { sessionStorage.setItem(KEY, JSON.stringify(t)); } catch {}
  location.reload();
  return true;
}

function showStuck() {
  if (document.getElementById('stuck')) return;
  const el = document.createElement('div');
  el.id = 'stuck';
  el.innerHTML = '화면이 계속 새로 고쳐져서 멈췄어요. <button type="button">다시 불러오기</button>';
  el.querySelector('button').addEventListener('click', () => {
    try { sessionStorage.removeItem(KEY); } catch {}
    location.reload();
  });
  document.body.appendChild(el);
}
