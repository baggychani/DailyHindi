// 기기 사이에 같이 쓰는 설정: 테마·예약 시각·로마자 줄·PDF·시작 언어·뺀 언어·TTS 속도와 음성
// 기록 파일 옆 settings.json — 기기 연동 중이면 연동 폴더(다른 컴퓨터와 같이)와 data/(이 컴퓨터 사본) 두 곳
// 기기마다 다른 것(기기 이름·창 크기·키·로그인·지금 언어)은 넣지 않음
// 모양 { v: { 이름: 값 }, at: { 이름: 바꾼 시각(ms) } }. 두 곳을 합칠 때 이름마다 나중에 바꾼 쪽
// (at 0 = 예전 설정에서 옮겨 온 값. 다른 컴퓨터에서 한 번이라도 바꾼 값이 있으면 그쪽)
import fs from 'node:fs';
import path from 'node:path';

export const PREFS_FILE = 'settings.json';
const MAX = 200000;

/**
 * rules: { 이름: 값 검사 } — 여기 없는 이름·틀린 값은 읽지도 쓰지도 않음
 * dirs: () => [이 컴퓨터 폴더, 연동 폴더 또는 null]
 * onChange: 값이 바뀔 때마다 (다른 컴퓨터에서 온 것 포함) — 서버가 이 컴퓨터 설정(config.json)에 옮겨 적음
 */
export function createPrefs({ rules, dirs, onChange = () => {}, log = () => {} }) {
  const valid = (k, v) => Object.hasOwn(rules, k) && rules[k](v) === true;
  const empty = () => ({ v: {}, at: {} });
  function read(dir) {
    const out = empty();
    if (!dir) return out;
    let raw;
    try {
      const file = path.join(dir, PREFS_FILE);
      if (fs.statSync(file).size > MAX) return out;
      raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch { return out; } // 없거나 아직 내려오는 중 → 다음에 다시
    for (const [k, v] of Object.entries(raw?.v || {})) {
      if (!valid(k, v)) continue;
      const at = Number(raw.at?.[k]);
      out.v[k] = v;
      out.at[k] = Number.isFinite(at) && at > 0 ? at : 0;
    }
    return out;
  }
  /** 이름마다 나중에 바꾼 쪽 (같은 시각이면 a) */
  function merge(a, b) {
    const out = { v: { ...a.v }, at: { ...a.at } };
    for (const k of Object.keys(b.v)) {
      if (!(k in out.v) || b.at[k] > out.at[k]) { out.v[k] = b.v[k]; out.at[k] = b.at[k]; }
    }
    return out;
  }
  /** 비교용: 이름 순서와 상관없이 같은 내용이면 같은 글 */
  const canon = (p) => JSON.stringify(Object.keys(p.v).sort().map((k) => [k, p.v[k], p.at[k]]));
  function write(dir, p) {
    if (!dir || !fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return; // 연동 폴더가 없으면 만들지 않음
    const file = path.join(dir, PREFS_FILE), tmp = `${file}.${process.pid}.tmp`;
    try { fs.writeFileSync(tmp, JSON.stringify(p)); fs.renameSync(tmp, file); }
    catch (e) { log('설정 저장 실패', path.basename(dir), e.message); try { fs.rmSync(tmp, { force: true }); } catch {} }
  }

  let P = empty(), pulled = 0;
  /** 두 곳 파일 + 지금 들고 있는 값 (연동 폴더가 같은 시각이면 앞섬) */
  function gather() {
    const [local, shared] = dirs();
    return { local, shared, files: [read(local), shared ? read(shared) : null] };
  }
  /** 파일을 다시 읽어 합침. 바뀌었으면 true. 이 컴퓨터 사본(data/)은 늘 맞춰 둠 */
  function pull() {
    pulled = Date.now();
    const { local, shared, files: [l, s] } = gather();
    const next = merge(merge(s || empty(), l), P);
    const changed = canon(next) !== canon(P);
    P = next;
    if (canon(l) !== canon(P) && Object.keys(P.v).length) write(local, P);
    return changed;
  }
  /** 연동 폴더까지 맞춤 (연결할 때·바꿀 때) */
  function push() {
    const { local, shared, files: [l, s] } = gather();
    if (canon(l) !== canon(P)) write(local, P);
    if (shared && canon(s) !== canon(P)) write(shared, P);
  }
  /** 바꾸기 { 이름: 값 } (여러 개를 한 번에): 다른 컴퓨터가 그사이 바꾼 다른 이름을 덮지 않게 먼저 읽고, 두 곳에 씀 */
  function update(changes) {
    const list = Object.entries(changes);
    if (!list.every(([k, v]) => valid(k, v))) throw new Error('설정 값을 확인해 주세요.');
    pull();
    const now = Date.now();
    for (const [k, v] of list) {
      if (JSON.stringify(P.v[k]) === JSON.stringify(v) && P.at[k] > 0) continue;
      P.v[k] = structuredClone(v);
      P.at[k] = Math.max(now, (P.at[k] || 0) + 1);
    }
    push();
    onChange();
  }
  return {
    /** 지금 값 (없으면 undefined) */
    get: (k) => P.v[k],
    /** 화면에 보낼 값 전부 */
    all: () => ({ ...P.v }),
    /** 1초 안에 읽었으면 그대로 (화면이 자주 물어도 파일은 가끔만). force면 바로 */
    refresh(force = false) { if ((force || Date.now() - pulled > 1000) && pull()) onChange(); },
    update,
    set: (k, v) => update({ [k]: v }),
    /** 예전 설정에서 옮겨 오기: 아직 없을 때만 (시각 0 → 다른 컴퓨터에서 바꾼 값이 이김) */
    seed(k, v) {
      if (k in P.v || !valid(k, v)) return false;
      P.v[k] = v;
      P.at[k] = 0;
      return true;
    },
    /** 옮겨 온 값(seed)까지 두 곳에 써 둠 (이미 같으면 안 씀) */
    save() { push(); },
    /** 처음 켤 때·개발실 초기화: 들고 있던 값을 버리고 파일에서 */
    reset() { P = empty(); pull(); onChange(); },
    /** 연동 폴더에 연결한 직후: 두 곳을 합쳐 양쪽에 씀 */
    connect() { pull(); push(); onChange(); },
  };
}
