import { LANG_IDS } from './lang.js';
import { todayStr } from './shared.js';

export const presets = {
  fresh: ['최초 방문자', 0, 0],
  profile: ['프로필만 만든 사용자', 0, 0],
  first: ['첫날 · 2문장 작성 중', 1, 2],
  goal: ['첫날 · 목표 달성', 1, 5],
  week: ['7일 연속 학습', 7, 5],
  month: ['30일 연속 학습', 30, 5],
  year: ['365일 연속 학습', 365, 5],
  return: ['60일 학습 후 3주 쉬고 복귀', 60, 5],
  multi: ['다국어 · 모든 언어로 30일', 30, 5],
  large: ['대량 기록 · 5,000문장', 500, 10],
  stress: ['화면 검수 · 긴 입력과 혼합 문자', 10, 5],
  custom: ['직접 설정', 30, 5],
};

const pad = n => String(n).padStart(2, '0');
export const minute = d => todayStr(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
export function validMinute(value) {
  return typeof value === 'string' && /^(19|20)\d\d-\d\d-\d\dT\d\d:\d\d$/.test(value)
    && minute(new Date(value)) === value;
}
export function jump(value, action) {
  const d = new Date(value);
  if (action === 'month') {
    const day = d.getDate();
    d.setMonth(d.getMonth() + 1, 1);
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  } else if (action === 'monday') d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
  else if (action === 'minute') d.setMinutes(d.getMinutes() + 1);
  else if (action.includes(':')) d.setHours(...action.split(':').map(Number));
  else d.setDate(d.getDate() + Number(action));
  return minute(d);
}

export function plan(input, now) {
  const { preset, lang } = input;
  if (!Object.hasOwn(presets, preset) || !LANG_IDS.includes(lang)) throw Error('사용자 유형과 언어를 골라 주세요.');
  const [label, defaultDays, defaultCount] = presets[preset];
  const custom = preset === 'custom';
  const days = custom ? input.days : defaultDays;
  const count = custom ? input.count : defaultCount;
  const rate = custom ? input.rate : 100;
  if (custom && ![[days, 1, 1000], [count, 1, 20], [rate, 1, 100]].every(([n, lo, hi]) =>
    Number.isInteger(n) && n >= lo && n <= hi)) throw Error('기간은 1~1,000일, 하루 문장은 1~20개, 참여율은 1~100%로 입력하세요.');
  const langs = preset === 'fresh' ? [] : preset === 'multi' ? [lang, ...LANG_IDS.filter(x => x !== lang)] : [lang];
  const active = Math.min(days, Math.max(1, Math.round(days * rate / 100)));
  const dates = [];
  for (let i = 0; i < active; i++) {
    const d = new Date(now);
    // 복귀자는 오늘부터 직전 21일을 비우고 그 전날까지 공부했다.
    const offset = active === 1 ? 0 : Math.round(i * (days - 1) / (active - 1));
    d.setDate(d.getDate() - offset - (preset === 'return' ? 22 : 0));
    dates.unshift(todayStr(d));
  }
  return { label, langs, dates, count, total: active * count * langs.length,
    stress: preset === 'stress',
    nickname: preset === 'fresh' ? '' : preset === 'stress' ? '🌏' + '가나다라마바사'.repeat(4) : '연습생', notes: !custom || !!input.notes,
    vocab: !custom || !!input.vocab, tags: !custom || !!input.tags };
}
