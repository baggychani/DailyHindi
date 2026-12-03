// 테마: <head>에서 바로 읽어 첫 화면부터 맞는 색 (깜빡임 없이)
// time(기본, '예약') = 라이트 시작~다크 시작 사이는 라이트 · light · dark · system(윈도우 설정)
(function () {
  var KEY = 'theme', SKEY = 'theme-sched', DEF = [420, 1140]; // 분 단위: 07:00, 19:00
  var sys = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
  var timer = 0;
  function mode() {
    try { var v = localStorage.getItem(KEY); if (v === 'light' || v === 'dark' || v === 'system') return v; } catch (e) {}
    return 'time';
  }
  function sched() {
    try {
      var v = (localStorage.getItem(SKEY) || '').split('-').map(Number);
      // 1440(24:00)은 00:00과 같은 시각 — 막대 오른쪽 끝에 두려고 따로 받음
      if (v.length === 2 && v[0] % 1440 !== v[1] % 1440 && v.every(function (n) { return n >= 0 && n <= 1440 && n % 1 === 0; })) return v;
    } catch (e) {}
    return DEF.slice();
  }
  function isDay(d) {
    var s = sched(), a = s[0] % 1440, b = s[1] % 1440, m = d.getHours() * 60 + d.getMinutes();
    return a < b ? m >= a && m < b : m >= a || m < b;
  }
  function resolve(m) {
    if (m === 'light' || m === 'dark') return m;
    if (m === 'system') return sys && sys.matches ? 'dark' : 'light';
    return isDay(new Date()) ? 'light' : 'dark';
  }
  // 다음 경계 시각에 한 번만 다시 계산 (새로고침 없이 색만 바뀜)
  function schedule() {
    clearTimeout(timer);
    if (mode() !== 'time') return;
    var now = new Date(), m = now.getHours() * 60 + now.getMinutes();
    var wait = Math.min.apply(null, sched().map(function (b) { return (b - m + 1440) % 1440 || 1440; }));
    timer = setTimeout(apply, Math.max(1000, wait * 60000 - now.getSeconds() * 1000 - now.getMilliseconds() + 1000));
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
  function setSched(a, b) {
    try { localStorage.setItem(SKEY, a + '-' + b); } catch (e) {}
    apply();
  }
  if (sys) (sys.addEventListener ? sys.addEventListener('change', apply) : sys.addListener(apply));
  // 잠자기 뒤 타이머가 밀렸을 때를 위해 창으로 돌아오면 한 번 확인
  document.addEventListener('visibilitychange', function () { if (!document.hidden) apply(); });
  window.addEventListener('storage', function (e) { if (e.key === KEY || e.key === SKEY) apply(); });
  window.appTheme = { mode: mode, set: set, sched: sched, setSched: setSched, apply: apply };
  apply();
})();
