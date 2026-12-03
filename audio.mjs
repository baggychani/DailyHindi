// 문장 소리 파일: 이름 짓기 · MP3 태그(ID3)
//
// 이름: 261203-1_hi_f_mujhe-subah-ki-chaay.mp3
//   날짜(YYMMDD)-그날 몇 번째 _ 언어 _ 음성 자리(f 여성·m 남성) _ 문장 앞부분 로마자(단어는 -, 40자 안팎)
//   → 이름순 = 날짜·문장 순서, 영문 소문자·숫자만 (휴대폰·클라우드·압축·Anki 어디서도 안 깨짐)
// 태그: 제목 = 문장 전체, 앨범 = DailyHindi 2026-12-03, 트랙 = 문장 번호, 설명 = 한국어 뜻, 아티스트 = 음성
//   → 파일 이름에 일부만 있어도 음악 앱·탐색기 속성에서 전체 문장·뜻으로 찾음
import { wordsOf } from './public/shared.js';
import { romanizeWord } from './public/roman.js';
import { translit } from './public/translit.js';

const SLUG_MAX = 40;

/** 단어 하나 → 로마자 (힌디어는 발음 고친 값 먼저, 싱할라·타밀은 표로, 라틴 문자는 악센트만 뺌) */
function romanOf(w, L, pron) {
  if (L.id === 'hi') return pron?.[w] || romanizeWord(w);
  return translit(w, L.id);
}

/** 파일 이름에 쓸 문장 조각: 영문 소문자·숫자, 단어 사이는 - */
export function slugOf(text, L, pron = {}) {
  const words = wordsOf(text)
    .map((t) => romanOf(t.text, L, pron).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ''))
    .filter(Boolean);
  let out = '';
  for (const w of words) {
    const next = out ? `${out}-${w}` : w;
    if (next.length > SLUG_MAX) break;
    out = next;
  }
  return out || (words[0] || '').slice(0, SLUG_MAX);
}

/** 261203-1_hi_f_mujhe-subah-ki-chaay.mp3 */
export function fileNameOf({ date, pos, voice, text }, L, pron) {
  const slug = slugOf(text, L, pron);
  return `${date.slice(2).replaceAll('-', '')}-${pos}_${L.id}_${voice}${slug ? `_${slug}` : ''}.mp3`;
}

// ── ID3v2.3 (글자는 UTF-16, 모든 음악 앱·Windows 탐색기가 읽음)
const ISO639 = { hi: 'hin', es: 'spa', si: 'sin', ta: 'tam' };
const u16 = (s) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(String(s), 'utf16le')]);
function frame(id, body) {
  const h = Buffer.alloc(10);
  h.write(id, 0, 'latin1');
  h.writeUInt32BE(body.length, 4);
  return Buffer.concat([h, body]);
}
const textFrame = (id, s) => frame(id, Buffer.concat([Buffer.from([1]), u16(s)]));
const commFrame = (s, lang = 'kor') => frame('COMM', Buffer.concat([Buffer.from([1]), Buffer.from(lang, 'latin1'), u16(''), Buffer.from([0, 0]), u16(s)]));

/** 앞에 붙은 ID3 떼기 (Azure는 보통 없음) */
function stripId3(buf) {
  if (buf.length < 10 || buf.toString('latin1', 0, 3) !== 'ID3') return buf;
  const size = (buf[6] << 21) | (buf[7] << 14) | (buf[8] << 7) | buf[9];
  return buf.subarray(10 + size);
}

/** MP3 앞에 태그 붙이기. tags: { title, artist, album, track, comment, lang, year } */
export function withId3(mp3, tags) {
  const frames = [
    tags.title && textFrame('TIT2', tags.title),
    tags.artist && textFrame('TPE1', tags.artist),
    tags.album && textFrame('TALB', tags.album),
    tags.track && textFrame('TRCK', String(tags.track)),
    tags.year && textFrame('TYER', String(tags.year)),
    ISO639[tags.lang] && textFrame('TLAN', ISO639[tags.lang]),
    tags.comment && commFrame(tags.comment),
  ].filter(Boolean);
  const body = Buffer.concat(frames);
  const n = body.length;
  const head = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, (n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]);
  return Buffer.concat([head, body, stripId3(mp3)]);
}

/** 태그 읽기 (테스트·확인용): { TIT2: '…', COMM: '…', … } */
export function readId3(buf) {
  const out = {};
  if (buf.toString('latin1', 0, 3) !== 'ID3') return out;
  const end = 10 + ((buf[6] << 21) | (buf[7] << 14) | (buf[8] << 7) | buf[9]);
  const dec = (b) => (b[0] === 1 ? b.subarray(3).toString('utf16le') : b.subarray(1).toString('latin1'));
  for (let p = 10; p + 10 <= end;) {
    const id = buf.toString('latin1', p, p + 4), size = buf.readUInt32BE(p + 4);
    if (!/^[A-Z0-9]{4}$/.test(id) || !size) break;
    const b = buf.subarray(p + 10, p + 10 + size);
    if (id === 'COMM') { const t = b.subarray(4); const z = t.indexOf(Buffer.from([0, 0]), 2); out.COMM = t.subarray(z + 2 + 2).toString('utf16le'); }
    else out[id] = dec(b);
    p += 10 + size;
  }
  return out;
}
