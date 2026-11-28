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
  const lines = String(text).split(/\r?\n/);
  const out = [];
  let pending = null;
  for (const raw of lines) {
    const tab = raw.indexOf('\t');
    if (tab >= 0) {
      const ko = raw.slice(0, tab).trim();
      const hi = raw.slice(tab + 1).trim().replace(/[ \t]*\t[ \t]*/g, ' ');
      if (!ko && !hi) continue;
      out.push({ ko, hi });
      pending = null;
      continue;
    }
    const line = raw.trim();
    if (!line) continue;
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
      // 뜻이 있으면 태그는 그 아래 줄(.tgs), 뜻이 없으면 뜻 자리에
      const nd = a?.note ? '<i class="nd"></i>' : '';
      // .gt = 뜻 글자(길면 … 로 자름), 메모 점은 가운데 맞춤에 안 들어가게 따로
      const gloss = !(a?.gloss || a?.note || tags) ? ''
        : a.gloss ? `<span class="gl"><span class="gt">${esc(a.gloss)}</span>${nd}${tags ? `<span class="tgs">${tags}</span>` : ''}</span>`
        : tags ? `<span class="gl"><span class="gt">${tags}</span>${nd}</span>`
        : `<span class="gl">${nd}</span>`;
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
export const noteToPlain = (n) => fmt(String(n ?? '').replace(CHIP_RE, '$1'), (_, x) => x);

export function remapNoteChips(note, sid, map) {
  return note.replace(CHIP_RE, (markup, label, source, indices) => {
    if (Number(source) !== sid) return markup;
    const mapped = indices.split(',').map((index) => map.get(Number(index)));
    if (mapped.some((index) => index == null)) return label;
    return chipMarkup(label, sid, [...new Set(mapped)].sort((a, b) => a - b).join(','));
  });
}
export const chipHTML = (w, sid, idx, extra = '') =>
  `<span class="mchip" contenteditable="false" lang="hi" data-w="${esc(w)}" data-ref="${sid}:${idx}"${extra}>${esc(w)}</span>`;

// 메모 글씨 서식: **굵게** *기울임* __밑줄__ ==형광펜== (한 줄 안에서만)
const FMT = [
  [/\*\*([^*\n]+?)\*\*/g, 'b'],
  [/__([^_\n]+?)__/g, 'u'],
  [/==([^=\n]+?)==/g, 'mark'],
  [/(^|[^*\w])\*(?=\S)([^*\n]*?\S)\*(?![*\w])/g, 'i'], // a*b, 2*3 같은 건 기울임 아님
];
const fmt = (s, wrap) => FMT.reduce((t, [re, tag]) => t.replace(re, (...m) => (tag === 'i' ? m[1] + wrap(tag, m[2]) : wrap(tag, m[1]))), s);

/** 저장된 메모 → HTML (칩은 span, 글씨 서식은 b·i·u·mark, 줄바꿈은 그대로 두고 pre-wrap으로 표시) */
export function noteToHTML(n) {
  const s = String(n ?? '');
  const chips = [];
  let html = '', last = 0;
  for (const m of s.matchAll(CHIP_RE)) {
    html += esc(s.slice(last, m.index)) + `\u0001${chips.length}\u0002`; // 칩은 잠시 자리표시 (서식 기호와 안 섞이게)
    chips.push(chipHTML(m[1], m[2], m[3]));
    last = m.index + m[0].length;
  }
  html = fmt(html + esc(s.slice(last)), (tag, x) => `<${tag}>${x}</${tag}>`);
  return html.replace(/\u0001(\d+)\u0002/g, (_, i) => chips[i]);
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
