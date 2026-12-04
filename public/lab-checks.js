export const screens = {
  laptop: [1366, 768, '작은 노트북'],
  desktop: [1920, 1080, '데스크톱'],
  wide: [2560, 1440, '대형 모니터'],
};
// 사이드바 순서. 내 교재(book: ['내 교재', '/book'])는 숨긴 동안 뺌 (book.js BOOK_ON)
export const views = { today: ['오늘', '/'], saved: ['즐겨찾기', '/saved'], vocab: ['단어장', '/vocab'], profile: ['프로필', '/settings/profile'] };
export const zooms = [100, 125, 150, 200];

export function checkPlan({ screen, view, zoom, theme }, lang) {
  if (!Object.hasOwn(screens, screen) || !Object.hasOwn(views, view) ||
      !zooms.includes(zoom) || !['light', 'dark'].includes(theme)) throw Error('화면 조건을 다시 선택하세요.');
  const [w, h] = screens[screen];
  return { width: Math.round(w * 100 / zoom), height: Math.round(h * 100 / zoom), scale: zoom / 100,
    key: [lang, screen, view, zoom, theme].join('-'), hash: views[view][1], theme };
}

// 작은 글꼴 가장자리의 색상 차이를 무시하고 달라진 점만 진한 분홍색으로 표시한다.
export function comparePixels(before, after, out, tolerance = 12) {
  if (!before.length || before.length % 4 || before.length !== after.length || out.length !== after.length)
    throw Error('두 화면의 크기가 달라요. 기준을 다시 저장하세요.');
  let count = 0;
  for (let i = 0; i < after.length; i += 4) {
    const changed = Math.abs(before[i] - after[i]) > tolerance || Math.abs(before[i+1] - after[i+1]) > tolerance
      || Math.abs(before[i+2] - after[i+2]) > tolerance || Math.abs(before[i+3] - after[i+3]) > tolerance;
    if (changed) count++;
    const gray = 165 + Math.round((after[i] + after[i+1] + after[i+2]) / 9);
    out[i] = changed ? 220 : gray;
    out[i+1] = changed ? 16 : gray;
    out[i+2] = changed ? 95 : gray;
    out[i+3] = 255;
  }
  return count;
}
