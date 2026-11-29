// 언어 설정: 언어마다 다른 것은 전부 여기에. 서버와 화면이 함께 씀 (DOM 없음)
// 프로그램 이름은 APP_NAME. 어느 언어도 기본이 아님 (처음 켜면 고름, 그다음은 시작 언어 설정)
// 기록은 언어마다 다른 파일(db)이라 서로 섞이지 않음
//
// 새 언어를 넣으려면: 아래에 항목 하나 추가 (예문 ex는 표시 코드 설명·사용법·AI 요청문에 쓰임)

export const LANGS = {
  hi: {
    id: 'hi',
    app: 'DailyHindi', appIt: 'Hindi',   // 사이드바: Daily<i>Hindi</i>
    name: '힌디어',
    glyph: 'अ',                          // 아이콘 글자
    color: { text: '#e2711d', dark: '#f39a4b', glyph: '#ff9f43' }, // 인도 국기 사프란: 이름(Hindi)·아이콘 글자 색
    flag: '<svg viewBox="0 0 30 20" aria-hidden="true"><rect width="30" height="20" fill="#fff"/><rect width="30" height="6.67" fill="#FF9933"/><rect y="13.33" width="30" height="6.67" fill="#138808"/><circle cx="15" cy="10" r="2.6" fill="none" stroke="#000080" stroke-width=".55"/><path d="M12.40 10.00L17.60 10.00M12.75 8.70L17.25 11.30M13.70 7.75L16.30 12.25M15.00 7.40L15.00 12.60M16.30 7.75L13.70 12.25M17.25 8.70L12.75 11.30" stroke="#000080" stroke-width=".22"/></svg>', // 인도 국기 (Windows는 국기 이모지가 글자로 보여서 그림으로)
    html: 'hi',                          // <… lang="hi">
    locale: 'hi',                        // 가나다 정렬 기준
    alpha: 'अ→ह',                        // 단어장 정렬 이름
    db: 'hindi.db',                      // 기록 파일 이름 (예전부터 이 이름)
    rom: true,                           // 로마자 발음 줄
    fold: false,                         // 단어장에서 대소문자 같은 단어로 볼지 (라틴 문자)
    tagHint: '사격, 여격, 과거분사 등',
    ex: {
      sent: 'मुझे सुबह की चाय बहुत पसंद है', ko: '나는 아침 차를 아주 좋아한다',
      word: 'चाय', g: 'f', gloss: '차', note: 'चाय पीना 차를 마시다',
      phrase: 'पसंद है', phraseGloss: '좋아하다', span: 'सुबह की चाय', one: 'बहुत',
      from: 'मुझे', to: 'पसंद', rangeA: 'पसंद', rangeB: 'है', cut: 'मुझे सुबह की चाय / बहुत पसंद है',
      lemmaWord: 'गया', lemmaGloss: '갔다', lemma: 'जाना', tagWord: 'मुझे', tagGloss: '나에게', tag: '여격',
      rom: 'chaay', far: 'अगर … तो', chips: '{मुझे + पसंद है}', chipNote: "'나에게 마음에 들다' 구조",
    },
  },
  es: {
    id: 'es',
    app: 'DailySpanish', appIt: 'Spanish',
    name: '스페인어',
    glyph: 'Ñ',
    color: { text: '#c8102e', dark: '#ff6b74', glyph: '#f6c000' }, // 스페인 국기 빨강·노랑
    flag: '<svg viewBox="0 0 30 20" aria-hidden="true"><rect width="30" height="20" fill="#AA151B"/><rect y="5" width="30" height="10" fill="#F1BF00"/></svg>', // 스페인 국기 (문장 없는 민간기 모양)
    html: 'es',
    locale: 'es',
    alpha: 'A→Z',
    db: 'spanish.db',
    rom: false,                          // 소리 나는 대로 읽어서 로마자 줄이 필요 없음
    fold: true,                          // Me / me 를 같은 단어로
    tagHint: '시제, 인칭, 재귀 등',
    ex: {
      sent: 'Me gusta mucho el té de la mañana', ko: '나는 아침 차를 아주 좋아한다',
      word: 'té', g: 'm', gloss: '차', note: 'tomar té 차를 마시다',
      phrase: 'me gusta', phraseGloss: '좋아하다', span: 'el té de la mañana', one: 'mucho',
      from: 'té', to: 'gusta', rangeA: 'el', rangeB: 'mañana', cut: 'Me gusta mucho / el té de la mañana',
      lemmaWord: 'fui', lemmaGloss: '갔다', lemma: 'ir', tagWord: 'gusta', tagGloss: '마음에 들다', tag: '3인칭',
      rom: '', far: 'si … entonces', chips: '{Me + gusta}', chipNote: "'나에게 마음에 들다' 구조 (gustar)",
    },
  },
};
export const LANG_IDS = Object.keys(LANGS);
export const APP_NAME = 'DailyLanguages';
/** 언어 설정. 모르는 id면 null (호출하는 쪽이 정해야 함) */
export const langOf = (id) => LANGS[id] || null;

/** 언어 색 CSS 변수 (style 속성에 넣음) */
export const langVars = (L) => `--lc:${L.color.text};--lcd:${L.color.dark};--lg:${L.color.glyph}`;

/** 단어장에서 같은 단어로 볼 때 쓰는 열쇠 (라틴 문자 언어는 소문자로) */
export const foldKey = (L, s) => (L.fold ? String(s).toLocaleLowerCase(L.locale) : String(s));
