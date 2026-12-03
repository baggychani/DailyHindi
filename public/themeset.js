// 설정 > 테마: 라이트·다크·시스템·예약, 예약은 24시간 막대에서 라이트·다크 시작 시각을 끌어서 정함
const T = () => window.appTheme;
const MODES = [['light', '라이트'], ['dark', '다크'], ['system', '시스템'], ['time', '예약']];
const STEP = 15, DAY = 1440;
const SUN = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2.8"/><path d="M8 1.7v1.4M8 12.9v1.4M1.7 8h1.4M12.9 8h1.4M3.55 3.55l1 1M11.45 11.45l1 1M3.55 12.45l1-1M11.45 4.55l1-1"/></svg>';
const MOON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.2 9.7A5.5 5.5 0 0 1 6.3 2.8a5.5 5.5 0 1 0 6.9 6.9z"/></svg>';
const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const pos = (m) => `calc(${m / DAY} * (100% - 22px) + 11px)`;

// 하늘 색: 낮은 새벽 복숭아 → 한낮 → 노을 산호, 밤은 저녁 보라 → 한밤 남색 → 새벽 푸름
const DAY_C = ['#ffa98a', '#ffc874', '#ffe39a', '#fff0c4', '#ffe39a', '#ffc06a', '#ff9478'];
const NIGHT_C = ['#7563b0', '#3e4290', '#242c66', '#141a3d', '#1f2a5e', '#30437f', '#5a6ea6'];
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const DAY_RGB = DAY_C.map(rgb), NIGHT_RGB = NIGHT_C.map(rgb);
const mix = (pal, u) => {
  const x = Math.min(1, Math.max(0, u)) * (pal.length - 1), i = Math.min(pal.length - 2, Math.floor(x)), f = x - i;
  return `rgb(${pal[i].map((c, k) => Math.round(c + (pal[i + 1][k] - c) * f)).join(',')})`;
};
function skyGradient(a, b) {
  const D = (b - a + DAY) % DAY, N = DAY - D;
  const at = (t) => { const d = (t - a + DAY) % DAY; return d < D ? mix(DAY_RGB, d / D) : mix(NIGHT_RGB, (d - D) / N); };
  const stops = [];
  for (let t = 0; t <= DAY; t += 20) if (t !== a && t !== b) stops.push([t, at(Math.min(t, DAY - 0.01))]);
  // 해·달 손잡이 자리에서 낮·밤이 또렷하게 갈림
  stops.push([a, mix(NIGHT_RGB, 1), 0], [a, mix(DAY_RGB, 0), 1], [b, mix(DAY_RGB, 1), 0], [b, mix(NIGHT_RGB, 0), 1]);
  stops.sort((p, q) => p[0] - q[0] || (p[2] ?? 0.5) - (q[2] ?? 0.5));
  return `linear-gradient(90deg, ${stops.map(([m, c]) => `${c} ${pos(m)}`).join(', ')})`;
}

export function themeSettingsHTML() {
  const mode = T()?.mode() || 'time';
  const [a, b] = T()?.sched() || [420, 1140];
  const knob = (k, m, icon, name) =>
    `<span class="sk sk-${k ? 'moon' : 'sun'}" data-k="${k}" role="slider" tabindex="0" aria-label="${name} 시작" aria-valuemin="0" aria-valuemax="${DAY - STEP}" aria-valuenow="${m}" aria-valuetext="${hm(m)}">${icon}<span class="stip" aria-hidden="true">${hm(m)}</span></span>`;
  const ticks = Array.from({ length: 25 }, (_, h) =>
    `<i class="tk${h % 3 ? '' : ' major'}" style="left:${pos(h * 60)}"></i>${h % 3 ? '' : `<span style="left:${pos(h * 60)}">${String(h).padStart(2, '0')}</span>`}`).join('');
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
        <span class="snow"></span>
        <span class="sghost"><span class="stip"></span></span>
        ${knob(0, a, SUN, '라이트')}${knob(1, b, MOON, '다크')}
      </div>
      <div class="sched-ticks">${ticks}</div>
    </div>
  </section>`;
}

export function bindThemeSettings(root) {
  const box = root.querySelector('.sched');
  const track = box.querySelector('.sched-track');
  const knobs = [...track.querySelectorAll('.sk')];
  const now = track.querySelector('.snow');
  const ghost = track.querySelector('.sghost');
  let v = T()?.sched() || [420, 1140];

  const draw = () => {
    knobs.forEach((k, i) => {
      k.style.left = `calc(${v[i] / DAY} * (100% - 22px))`;
      k.setAttribute('aria-valuenow', v[i]);
      k.setAttribute('aria-valuetext', hm(v[i]));
      k.querySelector('.stip').textContent = hm(v[i]);
      box.querySelector(`[data-v="${i}"]`).textContent = hm(v[i]);
    });
    track.style.background = skyGradient(v[0], v[1]);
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

  // 막대 위에 올리면 그 자리 시각을 미리 보여 줌
  track.addEventListener('pointermove', (e) => {
    if (track.classList.contains('drag')) return;
    const onKnob = !!e.target.closest('.sk');
    track.classList.toggle('hov', !onKnob);
    if (onKnob) return;
    const m = at(e.clientX);
    ghost.style.left = pos(m);
    ghost.firstChild.textContent = hm(m);
  });
  track.addEventListener('pointerleave', () => track.classList.remove('hov'));

  track.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const m = at(e.clientX);
    const k = e.target.closest('.sk');
    const dist = (i) => Math.abs(v[i] - m);
    const i = k ? +k.dataset.k : dist(0) <= dist(1) ? 0 : 1;
    track.setPointerCapture(e.pointerId);
    track.classList.remove('hov');
    track.classList.add('drag');
    knobs[i].classList.add('act');
    knobs[i].focus({ preventScroll: true });
    put(i, m);
    const move = (ev) => put(i, at(ev.clientX));
    const up = () => {
      track.classList.remove('drag');
      knobs[i].classList.remove('act');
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
