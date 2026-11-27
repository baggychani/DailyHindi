// 힌디어 → 쉽게 풀어 쓴 로마자 (aaj mein bergomi aur nayaa paik aayaa)
// 표기: आ=aa ई=ee(단어 끝은 i) ऊ=oo ए=e ऐ=ai ओ=o औ=au, 비음은 n (ें=ein, ैं=ain), 묵음 '아'는 규칙으로 탈락
import { tokenize, esc } from './shared.js';

const V_IND = { 'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऑ': 'o', 'ऍ': 'e' };
const MATRA = { 'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e' };
const CONS = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'ळ': 'l', 'व': 'v',
  'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
};
const NUKTA_C = { 'क': 'q', 'ख': 'kh', 'ग': 'gh', 'ज': 'z', 'फ': 'f', 'ड': 'r', 'ढ': 'rh', 'य': 'y' };
// 한 글자로 된 누크타 자음(क़ ख़ …) → 기본 자음 + ़
const PRECOMP = { 'क़': 'क', 'ख़': 'ख', 'ग़': 'ग', 'ज़': 'ज', 'ड़': 'ड', 'ढ़': 'ढ', 'फ़': 'फ', 'य़': 'य' };
const HALANT = '्', NUKTA = '़', ANUSVARA = 'ं', CANDRA = 'ँ', VISARGA = 'ः';

/** 데바나가리 덩어리 → 음절 단위 목록 */
function units(seg) {
  let s = '';
  for (const ch of seg) s += PRECOMP[ch] ? PRECOMP[ch] + NUKTA : ch;
  const u = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (CONS[ch]) {
      let c = CONS[ch];
      if (s[i + 1] === NUKTA) { c = NUKTA_C[ch] ?? c; i++; }
      const nx = s[i + 1];
      if (nx === HALANT) { u.push({ d: ch, c, v: '', dead: true }); i++; }
      else if (MATRA[nx]) { u.push({ d: ch, c, v: MATRA[nx] }); i++; }
      else u.push({ d: ch, c, v: 'a', inh: true });
    } else if (V_IND[ch]) u.push({ c: '', v: V_IND[ch], ind: true });
    else if (ch === ANUSVARA || ch === CANDRA) { const p = u[u.length - 1]; if (p) p.nas = ch === CANDRA ? 'c' : 'a'; }
    else if (ch === VISARGA) { const p = u[u.length - 1]; if (p) p.vis = true; }
    else if (ch >= '०' && ch <= '९') u.push({ raw: String(ch.charCodeAt(0) - 0x966) });
    else if (ch !== 'ऽ') u.push({ raw: ch }); // ऽ(아바그라하)는 생략
  }
  // ज्ञ → gy
  for (let i = 0; i < u.length - 1; i++) if (u[i].d === 'ज' && u[i].dead && u[i + 1].d === 'ञ') { u[i].c = 'g'; u[i + 1].c = 'y'; }
  return u;
}

const hasVowel = (x) => x && x.raw === undefined && !x.dead && !x.del && !!x.v;

/** 묵음 '아' 탈락: 단어 끝 + (모음)자음[아]자음(모음) 패턴, 오른쪽부터 */
function deleteSchwa(u) {
  const idx = u.map((x, i) => (x.raw === undefined ? i : -1)).filter((i) => i >= 0);
  if (idx.length < 2) return u; // 한 음절 단어는 그대로 (न = na)
  const L = idx[idx.length - 1];
  const before = u[idx[idx.length - 2]];
  if (u[L].inh && !u[L].nas && !before.dead) u[L].del = true; // मित्र 처럼 겹자음 뒤 끝 '아'는 유지
  for (let k = idx.length - 2; k >= 1; k--) {
    const x = u[idx[k]], prev = u[idx[k - 1]], next = u[idx[k + 1]];
    if (!x.inh || x.nas || x.vis) continue;
    if (!hasVowel(prev)) continue;
    if (!next.c || next.dead || !hasVowel(next)) continue;
    x.del = true;
  }
  return u;
}

function render(u) {
  const lastIdx = u.reduce((a, x, i) => (x.raw === undefined ? i : a), -1);
  let out = '';
  for (let i = 0; i < u.length; i++) {
    const x = u[i];
    if (x.raw !== undefined) { out += x.raw; continue; }
    let c = x.c;
    let v = x.dead || x.del ? '' : x.v;
    // 모음 뒤 ए → ye (लिए liye, गए gaye, भाषाएँ bhaashaayein)
    if (x.ind && x.v === 'e' && i > 0 && hasVowel(u[i - 1]) && /^(a|aa|i|ee)$/.test(u[i - 1].v)) c = 'y';
    if (v === 'ee' && i === lastIdx) v = 'i';
    if (x.nas) {
      const nx = u[i + 1];
      const nc = nx && nx.raw === undefined ? nx.c : '';
      if (/^(n|m)$/.test(nc)) out += c + v;                                    // मैंने → maine
      else if (x.nas === 'a' && /^(p|ph|b|bh|m)$/.test(nc)) out += c + v + 'm'; // संबंध → sambandh
      else out += c + (v === 'e' ? 'ein' : v === 'ai' ? 'ain' : v + 'n');
    } else out += c + v;
    if (x.vis) out += 'h';
  }
  return out;
}

/** 한 단어 (라틴 글자·하이픈 등은 그대로 두고 데바나가리 부분만 변환) */
export function romanizeWord(word) {
  return String(word).replace(/[ऀ-ॿ]+/g, (seg) => render(deleteSchwa(units(seg)))).replace(/[।॥]/g, '.');
}

/** 문장 → HTML. pron = { 단어: 고친 발음 } */
export function renderRoman(hi, pron = {}) {
  return tokenize(hi).map((t) => {
    if (t.type === 'space') return ' ';
    if (t.type === 'punct') return esc(t.text.replace(/[।॥]/g, '.'));
    return `<span class="rw" data-i="${t.idx}">${esc(pron[t.text] || romanizeWord(t.text))}</span>`;
  }).join('');
}
