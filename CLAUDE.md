# DailyLanguages (DailyHindi) — 코드 고칠 때 지킬 것

하루 다섯 문장씩 공부하는 로컬 앱. Node 서버 하나 + 브라우저 화면. **의존성 없음** (npm 패키지 추가 금지, Node 22.13+ 내장 `node:sqlite`).
사용자에게 하는 말·UI 문구·주석은 한국어.

## 파일 역할

| 파일 | 하는 일 |
|---|---|
| `server.mjs` | HTTP 서버·API·DB(언어마다 `data/<언어>.db`)·백업·기기 연동·코드 바뀌면 새로 켜기 |
| `chatgpt.mjs` | ChatGPT 로그인(OAuth)·질문 스트리밍. 토큰은 `data/chatgpt.json` |
| `tts.mjs` | 소리 만들기(browser·google·azure)·`data/tts-cache` 보관. Azure 키는 `data/tts.json`, 연결할 때 확인한 뒤 저장 |
| `audio.mjs` | 문장 소리 파일 이름(`261203-1_hi_f_slug.mp3`, 영문만)·ID3 태그. 파일은 기록 파일 옆 `audio/<앱 이름>/`, 표는 DB `audio` |
| `secret.mjs` | 금고: 토큰·키를 AES-GCM으로 암호화, 열쇠는 `data/secret.key`에 Windows DPAPI로 잠금 |
| `public/shared.js` | 서버·화면 공용 (DOM 없음). 토큰화·붙여넣기·렌더링·`esc` |
| `public/dhcode.js` | 표시 코드 읽기·쓰기, AI 요청문 규칙 (서버도 씀, DOM 없음) |
| `public/lang.js` | **언어마다 다른 것 전부** (글자 판별·구두점·로마자·글꼴·예문·AI 규칙·tts 음성) |
| `public/dom.js` | 화면 전용 공용 도구 `$` `$$` `debounce` `svgEl`. 파일마다 따로 만들지 말 것 |
| `public/app.js` | 화면 본체 (사이드바·날짜·단어장·설정) |
| `public/ai.js` · `sync.js` · `memo.js` · `links.js` · `marks.js` · `tts.js` | ChatGPT 패널 · 연동 · 메모 칩 · 화살표 · 펜 · 소리 재생 |
| `public/theme.js` · `themeset.js` · `reload.js` · `langmenu.js` | 테마 · 테마 예약 막대 · 자동 새로고침 반복 막기 · 언어 메뉴 |
| `public/translit.js` | 싱할라·타밀 → 로마자 (파일 이름용, DOM 없음) |
| `public/audiopage.js` | TTS 파일 관리 화면 (설정 > TTS > 파일 관리, `#/audio`) (지우기는 서버 휴지통 → 되돌리기) |
| `public/ttsset.js` | 설정의 TTS 카드: 엔진(Azure·Google 번역·브라우저) 고르기 + Azure 연결 (ChatGPT 카드 부품 `.ai-card` 그대로). 파일을 만들 음성 자리는 서버 `status().make` (m·f·g, 못 만들면 null) |

- 서버가 import 하는 파일을 늘리면 `server.mjs`의 `SERVER_FILES`에도 넣기 (업데이트 감지·테스트가 확인).
- 지금 언어는 서버가 `/boot.js`로 알려 줌. 화면은 `import * as BOOT`로만 읽고, 힌디어를 기본값으로 가정하지 않기.
- 내부 칸 이름 `hi`는 "공부하는 언어 문장"이라는 뜻 (스페인어여도 `hi`).
- 언어마다 있는 기능은 lang.js의 표시로 켜고 끔: `rom`(로마자 줄), `fold`(대소문자), `gender`(명사 성별 — 싱할라어·타밀어는 없음). 새 화면·AI 요청문에서 성별을 말할 때는 `L.gender`를 보고.
- 새 언어는 `test/lang.test`가 예시 표시 코드·예문·tts를 확인함.

## 보안 (ChatGPT 사용량·기록·키를 지키기)

- **모든 `/api` 요청은 `allowed()`를 거침**: Host(DNS 리바인딩), Origin·Sec-Fetch-Site(다른 사이트가 시키는 요청). 새 라우트도 예외 없이.
- **CSP**: 스크립트는 앱 파일만 (`script-src 'self'`). 인라인 `<script>`·`onclick=` 같은 속성·`eval`·`new Function` 금지. 이벤트는 JS에서 `addEventListener`.
  밖과 연결은 서버만 함 (`connect-src 'self'`). 화면이 외부 주소로 직접 fetch 하면 막힘 → 서버를 거치게.
  막힌 것은 `server.log`에 "CSP 막음"으로 남음.
- **화면에 넣는 글은 전부 `esc()`**. 사용자·AI가 쓴 글로 `innerHTML`을 만들 때 예외 없음. 링크는 `http(s)`만.
- **비밀(토큰·키)은 `data/*.json`에만, 금고로 암호화해서** (`vault.seal` → 파일, `vault.open` → 값. 권한 0600, 한 번에 바꿔치기 저장). 화면에 보내지 않기 (키는 끝 4자리만), 기기 연동·백업·저장소에 넣지 않기, 로그에 찍지 않기.
  예전 평문은 `open`이 그대로 읽으니 다시 `seal`해 저장. 못 풀면(`null`) 연결 끊긴 것으로.
- **요금이 나가는 바깥 호출은 횟수 제한**: ChatGPT 동시 3·1분 20번, TTS 새로 만들기 1분 60번·동시 2. 새 공급자도 같은 식으로.
- 사용자가 넣은 값으로 바깥 주소를 만들 때는 형식 검사 (예: Azure 지역 `^[a-z0-9]{2,30}$`) — 다른 서버로 새지 않게. XML·SSML에 넣는 글은 이스케이프.
- 바깥 서버 주소는 환경 변수로 바꿀 수 있게 (테스트가 가짜 서버를 씀): `DAILYHINDI_AI_API` `DAILYHINDI_AI_ISSUER` `DAILYHINDI_TTS_AZURE` `DAILYHINDI_TTS_GOOGLE`.

## 데이터 안전

- DB 칸 추가는 `addCol(table, col, def)`로 (예전 기록 파일도 열리게). 칸을 지우거나 뜻을 바꾸지 않기.
- 설정·비밀 파일 저장은 임시 파일에 쓰고 rename (`writeAtomic` 등, 쓰다 꺼져도 안 깨짐).
- 새 데이터를 만들면 백업·기기 연동에 들어가는지(또는 일부러 빼는지) 정하기.
- 사용자가 쓰는 길이 무제한 글은 서버에서 자르기 (`cut()`).

## 화면·문구

- **UI 문구는 짧게**: 표준 용어, 두세 단어. 설정 아래 설명 문장 금지. 같은 일을 하는 버튼을 두 군데 두지 않기, 같은 부품 다시 쓰기.
- 자동 새로고침·자동 전환은 반드시 `reload.js`의 `safeReload()`를 거치기 (반복 막기).
- 앱 창·링크·로그인·PDF용 브라우저는 **Chrome 먼저** (Edge를 기본으로 하지 않기).
- 무거운 것은 필요할 때만 그리기 (예: 단어장 펼친 내용은 펼칠 때만). 입력마다 부르는 것은 `debounce`.

## 테스트

- `npm test` — 임시 폴더의 빈 데이터로 따로 서버를 띄움. 진짜 데이터·계정·인터넷 안 씀. 커밋 전에 모두 통과해야 함.
- 테스트 파일마다 포트 범위가 겹치지 않게:
  server 5300~5899 · sync 5900~5989 · safety 6000~6899 · lang 6900~6989 · ai 7100~7999(가짜 OpenAI 포함) · update 8100~8499 · idle 8600~8999 · tts 9100~9799(가짜 Azure·Google 포함). secret은 포트 없음.
- `update.test`는 맨 위 `.mjs`를 모두 복사해서 띄움.

## 파일 다루기

- 줄 끝이 CRLF·LF 섞여 있음. 고칠 때 그 파일의 줄 끝을 그대로 두기.
- 커밋 메시지는 한국어로, 무엇을 왜 바꿨는지.
