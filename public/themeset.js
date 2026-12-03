// 설정 > 테마: 라이트·다크·시스템·예약, 예약은 24시간 막대에서 라이트·다크 시작 시각을 끌어서 정함
const T = () => window.appTheme;
const MODES = [['light', '라이트'], ['dark', '다크'], ['system', '시스템'], ['time', '예약']];
const STEP = 15, DAY = 1440;
const SUN = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2.8"/><path d="M8 1.7v1.4M8 12.9v1.4M1.7 8h1.4M12.9 8h1.4M3.55 3.55l1 1M11.45 11.45l1 1M3.55 12.45l1-1M11.45 4.55l1-1"/></svg>';
const MOON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.2 9.7A5.5 5.5 0 0 1 6.3 2.8a5.5 5.5 0 1 0 6.9 6.9z"/></svg>';
const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const pos = (m) => `calc(${m / DAY} * (100% - 22px) + 11px)`;

export function themeSettingsHTML() {
  const mode = T()?.mode() || 'time';
  const [a, b] = T()?.sched() || [420, 1140];
  const knob = (k, m, icon, name) =>
    `<span class="sk sk-${k ? 'moon' : 'sun'}" data-k="${k}" role="slider" tabindex="0" aria-label="${name} 시작" aria-valuemin="0" aria-valuemax="${DAY - STEP}" aria-valuenow="${m}" aria-valuetext="${hm(m)}">${icon}</span>`;
  return `<section class="set">
    <h2>테마</h2>
    <div class="seg seg-theme">
      ${MODES.map(([v, label]) => `<button data-theme-pick="${v}" class="${v === mode ? 'on' : ''}" aria-pressed="${v === mode}">${label}</button>`).join('')}
    </div>
    <div class="sched"${mode === 'time' ? '' : ' hidden'}>
      <div class="sched-top">
        <span class="sv sv-sun">${SUN}라이트<b data-v="0">${hm(a)}</b></span>
        <span class="sv sv-moon">${MOON}다크<b data-v="1">${hm(b)}</b></span>
      </div>
      <div class="sched-track">
        <span class="sd"></span><span class="sd"></span><span class="snow"></span>
        ${knob(0, a, SUN, '라이트')}${knob(1, b, MOON, '다크')}
      </div>
      <div class="sched-ticks">${[0, 6, 12, 18, 24].map((h) => `<span style="left:${pos(h * 60)}">${String(h).padStart(2, '0')}</span>`).join('')}</div>
    </div>
  </section>`;
}

export function bindThemeSettings(root) {
  const box = root.querySelector('.sched');
  const track = box.querySelector('.sched-track');
  const knobs = [...track.querySelectorAll('.sk')];
  const [d1, d2] = track.querySelectorAll('.sd');
  const now = track.querySelector('.snow');
  let v = T()?.sched() || [420, 1140];

  const draw = () => {
    knobs.forEach((k, i) => {
      k.style.left = `calc(${v[i] / DAY} * (100% - 22px))`;
      k.setAttribute('aria-valuenow', v[i]);
      k.setAttribute('aria-valuetext', hm(v[i]));
      box.querySelector(`[data-v="${i}"]`).textContent = hm(v[i]);
    });
    const [a, b] = v;
    if (a < b) {
      Object.assign(d1.style, { left: pos(a), right: 'auto', width: `calc(${(b - a) / DAY} * (100% - 22px))` });
      d2.hidden = true;
    } else {
      Object.assign(d1.style, { left: '0', right: 'auto', width: pos(b) });
      Object.assign(d2.style, { left: pos(a), right: '0', width: 'auto' });
      d2.hidden = false;
    }
  };
  const tick = () => {
    if (!box.isConnected) return;
    const d = new Date();
    now.style.left = pos(d.getHours() * 60 + d.getMinutes());
    setTimeout(tick, 60000 - d.getSeconds() * 1000);
  };
  const put = (i, m, save) => {
    m = ((Math.round(m / STEP) * STEP) % DAY + DAY) % DAY;
    if (m === v[1 - i]) return;
    v = i ? [v[0], m] : [m, v[1]];
    draw();
    if (save) T()?.setSched(v[0], v[1]);
  };
  const at = (x) => {
    const r = track.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (x - r.left - 11) / (r.width - 22)));
    return Math.min(DAY - STEP, Math.round((p * DAY) / STEP) * STEP); // 24:00은 00:00으로 튀지 않게 23:45까지
  };

  track.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const m = at(e.clientX);
    const k = e.target.closest('.sk');
    const dist = (i) => Math.abs(v[i] - m);
    const i = k ? +k.dataset.k : dist(0) <= dist(1) ? 0 : 1;
    track.setPointerCapture(e.pointerId);
    track.classList.add('drag');
    knobs[i].focus({ preventScroll: true });
    put(i, m);
    const move = (ev) => put(i, at(ev.clientX));
    const up = () => {
      track.classList.remove('drag');
      track.removeEventListener('pointermove', move);
      T()?.setSched(v[0], v[1]);
    };
    track.addEventListener('pointermove', move);
    track.addEventListener('pointerup', up, { once: true });
    track.addEventListener('pointercancel', up, { once: true });
    e.preventDefault();
  });
  knobs.forEach((k, i) => k.addEventListener('keydown', (e) => {
    const d = { ArrowRight: STEP, ArrowUp: STEP, ArrowLeft: -STEP, ArrowDown: -STEP, PageUp: 60, PageDown: -60 }[e.key];
    if (!d) return;
    e.preventDefault();
    let m = v[i] + d;
    if (m === v[1 - i]) m += d; // 겹치면 한 칸 건너뛰기
    put(i, m, true);
  }));

  root.querySelector('.seg-theme').addEventListener('click', (e) => {
    const b = e.target.closest('[data-theme-pick]');
    if (!b) return;
    T()?.set(b.dataset.themePick);
    root.querySelectorAll('[data-theme-pick]').forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
    box.hidden = b.dataset.themePick !== 'time';
  });

  draw();
  tick();
}
