import { previewSyncWall } from './sync.js';

const modes = {
  'ai-ok': ['AI 모의 응답', '오늘 화면에서 ChatGPT에 질문하면 짧은 연습 답변을 받아요.'],
  'ai-slow': ['AI 응답 지연', '질문을 보내고 8초 동안 기다리거나 정지 버튼을 눌러 보세요.'],
  'ai-limit': ['AI 사용량 초과', '질문을 보내면 한도 안내와 다시 시도 버튼이 나타나요.'],
  offline: ['인터넷 끊김', 'AI에 질문하거나 듣기를 눌러 보세요. 로컬 학습과 저장은 계속돼요.'],
  voice: ['음성 생성 실패', '문장 옆 듣기 버튼으로 실패 안내를 확인해 보세요.'],
  key: ['API 키 미등록', '문장 옆 듣기를 누르면 키가 없다는 안내가 나와요.'],
  busy: ['다른 기기에서 사용 중', '사용 중 안내를 띄워요. 안내의 버튼을 누르면 실험이 끝나요.'],
  missing: ['연동 폴더 없음', '폴더를 찾지 못한 화면을 띄워요. 실제 연동 설정은 바뀌지 않아요.'],
  save: ['저장 실패', '문장을 추가하거나 메모를 수정해 보세요. 실험 종료 후 추가 버튼을 다시 누르세요. 대기 중인 메모는 자동으로 저장을 재시도해요.'],
  empty: ['검색 결과 없음', '검색 화면을 열고 어떤 단어를 입력해도 빈 결과를 보여 줘요.'],
};

export function labTools({ get, bar, panel, change, simulate, error }) {
  get('#lab-tests').innerHTML = `<section><h2>오류 실험</h2>
    <p>이 창에서만 상황을 재현해요. 실제 인터넷이나 계정 설정은 바뀌지 않아요. 실험은 상단 버튼이나 새로고침으로 끝나요.</p>
    <p id="lab-hint"></p><div id="lab-modes"></div></section>`;
  const stop = document.createElement('button');
  stop.id = 'lab-stop';
  stop.hidden = true;
  bar.prepend(stop);
  let clearWall;
  function run(mode) {
    clearWall?.();
    clearWall = null;
    stop.hidden = !mode;
    bar.classList.toggle('testing', !!mode);
    if (mode) stop.textContent = modes[mode][0] + ' · 종료';
    if (mode === 'busy' || mode === 'missing') clearWall = previewSyncWall(mode, () => run(''));
    simulate(mode);
    panel.close();
  }
  stop.onclick = () => run('');
  for (const [id, [title, help]] of Object.entries(modes)) {
    const button = document.createElement('button');
    const name = document.createElement('b');
    name.textContent = title;
    const text = document.createElement('span');
    text.textContent = help;
    button.append(name, text);
    button.onclick = () => run(id);
    get('#lab-modes').append(button);
  }

  get('#lab-saves').innerHTML = `<section><h2>현재 상태 저장</h2>
    <p>게임처럼 이름을 붙여 두고 언제든 돌아와요. 먼저 작성 중인 문장을 저장하세요. 프로필, 학습 기록, 가상 시각과 화면 설정을 보관해요.</p>
    <form><label>저장 이름<input id="lab-name" maxlength="60" required placeholder="예) 첫 목표까지 한 문장"></label>
      <button class="lab-primary">현재 상태 저장</button></form>
    <p role="status"></p></section>
    <section><div class="lab-row"><h2>저장한 상태</h2><button id="lab-list">새로 고침</button></div>
    <p>불러오기 직전의 상태도 자동으로 보관해요. 다른 개발실 창도 함께 바뀌어요.</p>
    <div id="lab-manual"></div>
    <details><summary>자동 보관</summary><div id="lab-auto"></div></details></section>`;
  const status = get('#lab-saves [role=status]');
  const name = get('#lab-name');
  const manual = get('#lab-manual');
  const auto = get('#lab-auto');
  function card(item) {
    const el = document.createElement('article');
    el.innerHTML = `<b></b><small></small><p></p>
      <div class="lab-row"><button>불러오기</button><button>목록에서 삭제</button></div>
      <div hidden><p></p><div class="lab-row"><button>취소</button><button></button></div></div>`;
    el.querySelector('b').textContent = item.name;
    el.querySelector('small').textContent = new Date(item.saved).toLocaleString('ko-KR');
    el.querySelector('p').textContent = [item.lang, item.sentences == null ? '' : item.sentences.toLocaleString('ko-KR') + '문장',
      item.time ? '가상 ' + item.time.replace('T', ' ') : '실제 시간'].filter(Boolean).join(' · ');
    const [load, remove, cancel, ok] = el.querySelectorAll('button');
    const prompt = el.lastElementChild;
    function confirm(restore) {
      load.parentElement.hidden = true;
      prompt.hidden = false;
      prompt.querySelector('p').textContent = restore
        ? '저장된 상태로 돌아갈까요? 저장하지 않은 입력은 사라져요.'
        : '목록에서 지울까요? 파일은 sandbox/removed에 남아요.';
      ok.textContent = restore ? '지금 불러오기' : '삭제하기';
      ok.onclick = async () => {
        if (restore) return change('reset', { confirm: 'new', restore: item.id });
        if (await change('remove', { id: item.id, confirm: 'remove' })) {
          status.textContent = '목록에서 지웠어요.';
          await list();
        }
      };
      cancel.focus();
    }
    load.onclick = () => confirm(true);
    remove.onclick = () => confirm(false);
    cancel.onclick = () => { prompt.hidden = true; load.parentElement.hidden = false; load.focus(); };
    return el;
  }
  async function list() {
    try {
      const r = await fetch('/api/lab/snapshots', { cache: 'no-store' });
      if (!r.ok) throw Error();
      const { items } = await r.json();
      manual.replaceChildren();
      auto.replaceChildren();
      for (const item of items) (item.auto ? auto : manual).append(card(item));
      if (!manual.childElementCount) manual.textContent = '아직 직접 저장한 상태가 없어요.';
      auto.previousElementSibling.textContent = '자동 보관 (' + auto.childElementCount + ')';
    } catch { error.textContent = '저장 목록을 읽지 못했어요. 새로 고침을 눌러 주세요.'; }
  }
  get('#lab-list').onclick = list;
  get('#lab-saves form').onsubmit = async e => {
    e.preventDefault();
    status.textContent = '';
    if (await change('save', { name: name.value })) {
      status.textContent = '“' + name.value.trim() + '” 저장 완료';
      name.value = '';
      await list();
    }
  };
  return {
    page(name) { if (name === 'saves') list(); },
    ready(lang) {
      get('#lab-hint').textContent = lang ? 'AI와 음성은 오늘 화면에서 시험하세요.' : '먼저 내 개발실에서 언어를 선택해 주세요.';
      for (const button of get('#lab-modes').children) button.disabled = !lang;
    },
  };
}
