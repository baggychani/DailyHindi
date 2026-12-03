// 싱할라·타밀 문자 → 쉬운 로마자 (영문 소문자). 지금은 소리 파일 이름에 씀 (나중에 로마자 발음 줄에도 쓸 수 있음)
// 글자마다: 자음 + (모음 기호 | 비라마=모음 없음 | 아무것도 없으면 a). 긴 모음은 두 번 (aa, ii)
// 서버와 화면이 함께 씀 (DOM 없음)

const SCRIPTS = {
  si: {
    vowels: { 'අ': 'a', 'ආ': 'aa', 'ඇ': 'ae', 'ඈ': 'aae', 'ඉ': 'i', 'ඊ': 'ii', 'උ': 'u', 'ඌ': 'uu', 'ඍ': 'ru', 'ඎ': 'ruu', 'ඏ': 'lu', 'ඐ': 'luu', 'එ': 'e', 'ඒ': 'ee', 'ඓ': 'ai', 'ඔ': 'o', 'ඕ': 'oo', 'ඖ': 'au' },
    cons: {
      'ක': 'k', 'ඛ': 'kh', 'ග': 'g', 'ඝ': 'gh', 'ඞ': 'ng', 'ඟ': 'ng', 'ච': 'ch', 'ඡ': 'chh', 'ජ': 'j', 'ඣ': 'jh', 'ඤ': 'ny', 'ඥ': 'gny', 'ඦ': 'nj',
      'ට': 't', 'ඨ': 'th', 'ඩ': 'd', 'ඪ': 'dh', 'ණ': 'n', 'ඬ': 'nd', 'ත': 't', 'ථ': 'th', 'ද': 'd', 'ධ': 'dh', 'න': 'n', 'ඳ': 'nd',
      'ප': 'p', 'ඵ': 'ph', 'බ': 'b', 'භ': 'bh', 'ම': 'm', 'ඹ': 'mb', 'ය': 'y', 'ර': 'r', 'ල': 'l', 'ව': 'v', 'ශ': 'sh', 'ෂ': 'sh', 'ස': 's', 'හ': 'h', 'ළ': 'l', 'ෆ': 'f',
    },
    signs: { 'ා': 'aa', 'ැ': 'ae', 'ෑ': 'aae', 'ි': 'i', 'ී': 'ii', 'ු': 'u', 'ූ': 'uu', 'ෘ': 'ru', 'ෲ': 'ruu', 'ෟ': 'lu', 'ෳ': 'luu', 'ෙ': 'e', 'ේ': 'ee', 'ෛ': 'ai', 'ො': 'o', 'ෝ': 'oo', 'ෞ': 'au' },
    virama: '්',
    marks: { 'ං': 'ng', 'ඃ': 'h' },
  },
  ta: {
    vowels: { 'அ': 'a', 'ஆ': 'aa', 'இ': 'i', 'ஈ': 'ii', 'உ': 'u', 'ஊ': 'uu', 'எ': 'e', 'ஏ': 'ee', 'ஐ': 'ai', 'ஒ': 'o', 'ஓ': 'oo', 'ஔ': 'au' },
    cons: {
      'க': 'k', 'ங': 'ng', 'ச': 'ch', 'ஞ': 'ny', 'ட': 't', 'ண': 'n', 'த': 'th', 'ந': 'n', 'ப': 'p', 'ம': 'm', 'ய': 'y', 'ர': 'r', 'ல': 'l', 'வ': 'v',
      'ழ': 'zh', 'ள': 'l', 'ற': 'r', 'ன': 'n', 'ஜ': 'j', 'ஷ': 'sh', 'ஸ': 's', 'ஹ': 'h', 'ஶ': 'sh',
    },
    signs: { 'ா': 'aa', 'ி': 'i', 'ீ': 'ii', 'ு': 'u', 'ூ': 'uu', 'ெ': 'e', 'ே': 'ee', 'ை': 'ai', 'ொ': 'o', 'ோ': 'oo', 'ௌ': 'au' },
    virama: '்',
    marks: { 'ஃ': 'h', 'ௗ': '' },
  },
};

/** 그 언어 문자를 로마자로. 표가 없는 언어·다른 글자는 그대로 둠 */
export function translit(text, lang) {
  const T = SCRIPTS[lang];
  if (!T) return String(text);
  const s = [...String(text).normalize('NFC').replace(/[‌‍]/g, '')];
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (T.cons[c] != null) {
      out += T.cons[c];
      const n = s[i + 1];
      if (n === T.virama) i++;
      else if (T.signs[n] != null) { out += T.signs[n]; i++; }
      else out += 'a';
    } else if (T.vowels[c] != null) out += T.vowels[c];
    else if (T.signs[c] != null) out += T.signs[c];
    else if (T.marks[c] != null) out += T.marks[c];
    else if (c !== T.virama) out += c;
  }
  return out;
}
