// 화면 밝기: <head>에서 바로 읽어 첫 화면부터 맞는 색 (깜빡임 없이)
// time(기본) = 7시~19시 라이트, 그 밖은 다크 · light · dark · system(윈도우 설정 따라)
(function () {
  var KEY = 'theme', DAY_FROM = 7, DAY_TO = 19;
  var sys = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
  var timer = 0;
  function mode() {
    try { var v = localStorage.getItem(KEY); if (v === 'light' || v === 'dark' || v === 'system') return v; } catch (e) {}
    return 'time';
  }
  function isDay(d) { var h = d.getHours(); return h >= DAY_FROM && h < DAY_TO; }
  function resolve(m) {
    if (m === 'light' || m === 'dark') return m;
    if (m === 'system') return sys && sys.matches ? 'dark' : 'light';
    return isDay(new Date()) ? 'light' : 'dark';
  }
  // 다음 7시·19시에 한 번만 다시 계산 (반복 새로고침 없음, 색만 바뀜)
  function schedule() {
    clearTimeout(timer);
    if (mode() !== 'time') return;
    var now = new Date(), next = new Date(now);
    next.setMinutes(0, 5, 0);
    next.setHours(isDay(now) ? DAY_TO : (now.getHours() >= DAY_TO ? DAY_FROM + 24 : DAY_FROM));
    timer = setTimeout(apply, Math.max(60000, next - now));
  }
  function apply() {
    var t = resolve(mode()), root = document.documentElement;
    if (root.dataset.theme !== t) root.dataset.theme = t;
    schedule();
  }
  function set(m) {
    try { if (m === 'time') localStorage.removeItem(KEY); else localStorage.setItem(KEY, m); } catch (e) {}
    apply();
  }
  if (sys) (sys.addEventListener ? sys.addEventListener('change', apply) : sys.addListener(apply));
  // 절전·잠자기 뒤 타이머가 밀렸을 때를 위해 창으로 돌아오면 한 번 확인
  document.addEventListener('visibilitychange', function () { if (!document.hidden) apply(); });
  window.addEventListener('storage', function (e) { if (e.key === KEY) apply(); });
  window.appTheme = { mode: mode, set: set, apply: apply };
  apply();
})();
