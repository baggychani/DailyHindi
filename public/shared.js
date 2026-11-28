// 브라우저와 서버가 함께 쓰는 유틸 (토큰화, 붙여넣기 파싱, 렌더링)

export const DEV = /[ऀ-ॿ]/;

const PUNCT_RE = /^([“"'‘(\[«]*)(.*?)([,，।॥!?.;:”"'’)\]»…]*)$/u;

/** 힌디어 문장을 단어/구두점/공백 토큰으로 나눈다. 단어에는 0부터 idx 부여 */
export function tokenize(hi = '') {
  const out = [];
  let idx = 0;
  for (const p of String(hi).split(/(\s+)/)) {
    if (!p) continue;
    if (/^\s+$/.test(p)) { out.push({ type: 'space', text: p }); continue; }
    const [, pre, core, post] = p.match(PUNCT_RE);
    if (!core) { out.push({ type: 'punct', text: p }); continue; }
    if (pre) out.push({ type: 'punct', text: pre });
    out.push({ type: 'word', text: core, idx: idx++ });
    if (post) out.push({ type: 'punct', text: post });
  }
  return out;
}

export const wordsOf = (hi) => tokenize(hi).filter((t) => t.type === 'word');

/** "한국어<TAB>힌디어" 줄들을 파싱. 탭이 없으면 한국어/힌디어 줄을 순서대로 짝짓는다 */
export function parsePaste(text = '') {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out = [];
  let pending = null;
  for (const line of lines) {
    if (line.includes('\t')) {
      let ko = '', hi = '';
      for (const c of line.split('\t').map((s) => s.trim()).filter(Boolean)) {
        if (DEV.test(c)) hi = hi ? `${hi} ${c}` : c;
        else ko = ko ? `${ko} ${c}` : c;
      }
      out.push({ ko, hi });
      pending = null;
      continue;
    }
    const isHi = DEV.test(line);
    const key = isHi ? 'hi' : 'ko';
    if (pending && !pending[key]) { pending[key] = line; pending = null; continue; }
    pending = { ko: isHi ? '' : line, hi: isHi ? line : '' };
    out.push(pending);
  }
  return out;
}

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** 저장된 태그 "사격,복수" → ['사격', '복수'] */
export const tagList = (s) => String(s ?? '').split(',').map((t) => t.trim()).filter(Boolean);

/** 힌디어 문장을 단어 span으로 렌더링 (성별 배지 + 뜻 + 태그) */
export function renderHindi(hi, anns = [], { showAnn = true } = {}) {
  const map = new Map((anns || []).map((a) => [a.idx, a]));
  return tokenize(hi)
    .map((t) => {
      if (t.type === 'space') return ' ';
      if (t.type === 'punct') return `<span class="p">${esc(t.text)}</span>`;
      const a = showAnn ? map.get(t.idx) : null;
      const cls = ['w'];
      if (a?.gloss) cls.push('hasgl');
      if (a?.note) cls.push('hasnote');
      const badge = a?.gender ? `<span class="g g-${a.gender}">${a.gender}</span>` : '';
      // 뜻 줄(단어 아래): 뜻 · 태그(작은 테두리 꼬리표) · 메모 표시 점 — 글자 위·옆은 마트라와 겹침
      const tags = tagList(a?.tags).map((x) => `<i class="tg">${esc(x)}</i>`).join('');
      const gloss = a?.gloss || a?.note || tags
        ? `<span class="gl">${a.gloss ? esc(a.gloss) : ''}${tags}${a.note ? '<i class="nd"></i>' : ''}</span>` : '';
      // 뜻은 .wt 안에 넣어서 배지를 뺀 단어 글자 기준으로 가운데 정렬
      return `<span class="${cls.join(' ')}" data-i="${t.idx}">${badge}<span class="wt">${esc(t.text)}${gloss}</span></span>`;
    })
    .join('');
}

// ── 메모 속 단어 칩: 저장 형식 [[글자|문장id:단어idx,단어idx…]]
//    여러 단어면 이어진 단어는 공백, 떨어진 단어는 " … " 로 이은 글자 (예: अगर … तो)
export const CHIP_RE = /\[\[([^\]|\n]+)\|(\d+):([\d,]+)\]\]/g;
// 칩 글자에 [ ] | 줄바꿈이 들어가면 저장 형식이 깨지므로 뺌 (칩 글자를 직접 고칠 때 등)
export const chipLabel = (w) => String(w ?? '').replace(/[[\]|\n]+/g, ' ').replace(/\s+/g, ' ').trim();
export const chipMarkup = (w, sid, idx) => `[[${chipLabel(w) || '…'}|${sid}:${idx}]]`;
export const noteToPlain = (n) => String(n ?? '').replace(CHIP_RE, '$1');
export const chipHTML = (w, sid, idx, extra = '') =>
  `<span class="mchip" contenteditable="false" lang="hi" data-w="${esc(w)}" data-ref="${sid}:${idx}"${extra}>${esc(w)}</span>`;

/** 저장된 메모 → HTML (칩은 span, 줄바꿈은 그대로 두고 pre-wrap으로 표시) */
export function noteToHTML(n) {
  const s = String(n ?? '');
  let html = '', last = 0;
  for (const m of s.matchAll(CHIP_RE)) {
    html += esc(s.slice(last, m.index)) + chipHTML(m[1], m[2], m[3]);
    last = m.index + m[0].length;
  }
  return html + esc(s.slice(last));
}

const WD = ['일', '월', '화', '수', '목', '금', '토'];
export function fmtDate(d, style = 'long') {
  const [y, m, dd] = d.split('-').map(Number);
  const w = WD[new Date(y, m - 1, dd).getDay()];
  if (style === 'long') return `${m}월 ${dd}일 ${w}요일`;
  if (style === 'full') return `${y}년 ${m}월 ${dd}일 (${w})`;
  return `${m}월 ${dd}일`;
}
export const weekday = (d) => { const [y, m, dd] = d.split('-').map(Number); return WD[new Date(y, m - 1, dd).getDay()]; };

export function todayStr(n = new Date()) {
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
}
