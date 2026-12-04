import { DatabaseSync } from 'node:sqlite';
import { wordsOf, todayStr } from './public/shared.js';
import { minute } from './public/lab-plan.js';

// 언어별로 한국어 뜻과 실제 단어 위치가 일치하는 짧은 예문만 사용한다.
const samples = {
  hi: [['यह पानी है।', 'पानी'], ['यह किताब है।', 'किताब'], ['यह घर है।', 'घर'], ['यह दूध है।', 'दूध']],
  es: [['Esto es agua.', 'agua'], ['Esto es un libro.', 'libro'], ['Esto es una casa.', 'casa'], ['Esto es leche.', 'leche']],
  si: [['මේ වතුර.', 'වතුර'], ['මේ පොතක්.', 'පොතක්'], ['මේ ගෙයක්.', 'ගෙයක්'], ['මේ කිරි.', 'කිරි']],
  ta: [['இது தண்ணீர்.', 'தண்ணீர்'], ['இது ஒரு புத்தகம்.', 'புத்தகம்'], ['இது ஒரு வீடு.', 'வீடு'], ['இது பால்.', 'பால்']],
};
const meanings = ['물', '책', '집', '우유'];
const numbers = { hi: 'कमरा नंबर', es: 'Habitación número', si: 'කාමර අංක', ta: 'அறை எண்' };

export function seed(file, lang, spec, now, initSchema) {
  const d = new DatabaseSync(file);
  try {
    initSchema(d, lang);
    const insert = d.prepare('INSERT INTO sentences(date,pos,ko,hi,note,created_at) VALUES(?,?,?,?,?,?)');
    const word = d.prepare('INSERT INTO words(sentence_id,idx,surface,gloss,tags,updated_at) VALUES(?,?,?,?,?,?)');
    // 예문이 없는 새 언어도 개발실이 멈추지 않게: lang.js의 기본 예문과 숫자 문장만 씀
    const examples = (samples[lang.id] || []).map(([sent, token], i) => ({
      sent, word: token, ko: '이것은 ' + meanings[i] + (i === 3 ? '예요.' : '이에요.'), gloss: meanings[i],
    }));
    examples.unshift(lang.ex);
    d.exec('BEGIN');
    let index = 0;
    for (const date of spec.dates) {
      const at = date === todayStr(now) ? minute(now).replace('T', ' ') + ':00' : date + ' 09:00:00';
      for (let pos = 1; pos <= spec.count; pos++) {
        const n = ++index;
        let ex = pos > 5 ? { ko: n + '호실', sent: [numbers[lang.id], n].filter(Boolean).join(' '), word: String(n), gloss: n + '번' }
          : examples[(n - 1) % examples.length];
        let note = spec.notes ? '연습 메모 · ' + n + '번째 문장' : '';
        if (spec.stress) {
          const mix = 'हिन्दी · ¿Qué tal? · සිංහල · தமிழ் · 한글 · 👩🏽‍💻 · <예시> & "기호"';
          if (pos === 1) ex = { ...ex, ko: '긴문장'.repeat(666), sent: ex.word + ' ' + 'a'.repeat(1999 - ex.word.length) };
          if (pos === 2) ex = { ...ex, ko: mix, sent: ex.word + ' ' + mix.repeat(8) };
          if (pos === 3) note = ('긴 메모 ' + mix + '\n').repeat(40);
          if (pos === 4) ex = { ...ex, gloss: '단어뜻'.repeat(40) };
        }
        const { lastInsertRowid } = insert.run(date, pos, ex.ko, ex.sent, note, at);
        const tok = spec.vocab && wordsOf(ex.sent).find(t => t.text === ex.word);
        if (tok) {
          const tags = spec.stress ? Array.from({ length: 6 }, (_, i) => '검수' + ((n - 1) * 6 + i + 1)).join(',')
            : spec.tags ? (pos > 5 ? '숫자' : '일상') : '';
          word.run(lastInsertRowid, tok.idx, tok.text, ex.gloss, tags, at);
        }
      }
    }
    d.exec('COMMIT');
  } finally { d.close(); }
}
