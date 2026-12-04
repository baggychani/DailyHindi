// 설정 > 테마: 라이트·다크·시스템·예약, 예약은 24시간 막대에서 라이트·다크 시작 시각을 끌어서 정함
import { savePref } from './prefs.js';

const T = () => window.appTheme;
const MODES = [['light', '라이트'], ['dark', '다크'], ['system', '시스템'], ['time', '예약']];
const STEP = 15, DAY = 1440;
const SUN = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2.8"/><path d="M8 1.7v1.4M8 12.9v1.4M1.7 8h1.4M12.9 8h1.4M3.55 3.55l1 1M11.45 11.45l1 1M3.55 12.45l1-1M11.45 4.55l1-1"/></svg>';
const MOON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.2 9.7A5.5 5.5 0 0 1 6.3 2.8a5.5 5.5 0 1 0 6.9 6.9z"/></svg>';
const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const pos = (m) => `calc(${m / DAY} * (100% - 22px) + 11px)`;

// 하늘 색: 낮·밤 모두 경계에서 장밋빛으로 만나 한 흐름으로 이어짐
// 낮 = 새벽 장미 → 살구 → 한낮 금빛 → 노을 장미, 밤 = 저녁 모브 → 보라 → 한밤 남보라 → 새벽 모브
const DAY_C = ['#f4a3a6', '#ffbf98', '#ffd79a', '#ffe4ad', '#ffd593', '#ffb78f', '#f2989f'];
const NIGHT_C = ['#c78fb8', '#9579c6', '#6262b4', '#3f448f', '#33397f', '#3d4590', '#6466b5', '#9b83c6', '#d099b6'];
// 섞기는 OKLab에서 (sRGB로 섞으면 경계가 탁해짐)
const lin = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c) => Math.round(255 * Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)));
function oklab(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16)));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function srgb([L, A, B]) {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return `rgb(${gam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)},${gam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)},${gam(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)})`;
}
const DAY_RGB = DAY_C.map(oklab), NIGHT_RGB = NIGHT_C.map(oklab);
const mix = (pal, u) => {
  const x = Math.min(1, Math.max(0, u)) * (pal.length - 1), i = Math.min(pal.length - 2, Math.floor(x)), f = x - i;
  return srgb(pal[i].map((c, k) => c + (pal[i + 1][k] - c) * f));
};
// 별: 자리는 고정(매번 같은 하늘), 밤 구간에서만 보이고 한밤에 가까울수록 밝게
const STARS = (() => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: 34 }, (_, i) => ({ m: Math.round(rnd() * DAY), y: 18 + rnd() * 64, big: i % 9 === 0, tw: i % 3 === 0, d: (rnd() * 4).toFixed(2) }));
})();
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
    `<span class="sk sk-${k ? 'moon' : 'sun'}" data-k="${k}" role="slider" tabindex="0" aria-label="${name} 시작" aria-valuemin="0" aria-valuemax="${DAY}" aria-valuenow="${m}" aria-valuetext="${hm(m)}">${icon}<span class="stip" aria-hidden="true">${hm(m)}</span></span>`;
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
        <span class="ssky"><span class="sglow"></span>${STARS.map((s) => `<i class="star${s.big ? ' big' : ''}${s.tw ? ' tw' : ''}" style="top:${s.y.toFixed(1)}%;animation-delay:-${s.d}s"></i>`).join('')}</span>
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
  const glow = track.querySelector('.sglow');
  const stars = [...track.querySelectorAll('.star')];
  let v = T()?.sched() || [420, 1140];

  const draw = () => {
    knobs.forEach((k, i) => {
      k.style.left = `calc(${v[i] / DAY} * (100% - 22px))`;
      k.setAttribute('aria-valuenow', v[i]);
      k.setAttribute('aria-valuetext', hm(v[i]));
      k.querySelector('.stip').textContent = hm(v[i]);
      box.querySelector(`[data-v="${i}"]`).textContent = hm(v[i]);
    });
    const [a, b] = v, D = (b - a + DAY) % DAY, N = DAY - D;
    track.style.background = skyGradient(a, b);
    // 한낮 빛: 낮 한가운데에 부드럽게 번지는 밝은 기운
    glow.style.left = pos((a + D / 2) % DAY);
    glow.style.width = `calc(${(D / DAY) * 0.7} * (100% - 22px))`;
    stars.forEach((el, i) => {
      const s = STARS[i], d = (s.m - b + DAY) % DAY;
      const depth = d < N ? Math.sin((Math.PI * d) / N) : 0;
      el.style.left = pos(s.m);
      el.style.opacity = Math.max(0, (depth - 0.2) / 0.8).toFixed(2);
    });
  };
  const tick = () => {
    if (!box.isConnected) return;
    const d = new Date();
    now.style.left = pos(d.getHours() * 60 + d.getMinutes());
    setTimeout(tick, 60000 - d.getSeconds() * 1000);
  };
  // 0(00:00)과 1440(24:00)은 같은 시각, 막대 양 끝 어디든 둘 수 있음
  const put = (i, m, save) => {
    m = Math.round(m / STEP) * STEP;
    if (m < 0) m += DAY; else if (m > DAY) m -= DAY;
    if (m % DAY === v[1 - i] % DAY) return;
    v = i ? [v[0], m] : [m, v[1]];
    draw();
    if (save) { T()?.setSched(v[0], v[1]); savePref('themeSched', [...v]); }
  };
  const at = (x) => {
    const r = track.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (x - r.left - 11) / (r.width - 22)));
    return Math.round((p * DAY) / STEP) * STEP;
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
      savePref('themeSched', [...v]);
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
    if (m % DAY === v[1 - i] % DAY) m += d; // 겹치면 한 칸 건너뛰기
    put(i, m, true);
  }));

  root.querySelector('.seg-theme').addEventListener('click', (e) => {
    const b = e.target.closest('[data-theme-pick]');
    if (!b) return;
    T()?.set(b.dataset.themePick);
    savePref('theme', b.dataset.themePick);
    root.querySelectorAll('[data-theme-pick]').forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
    box.hidden = b.dataset.themePick !== 'time';
  });

  draw();
  tick();
}
