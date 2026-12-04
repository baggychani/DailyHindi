import { screens, views, zooms, comparePixels } from './lab-checks.js';

export function reviewTools(get, headers, withSavedNotes, stress) {
  const root = get('#lab-review');
  root.innerHTML = `<section><h2>화면 크기와 변경점 확인</h2>
    <p>학습 언어를 선택한 뒤 사용하세요. 선택한 화면만 이 컴퓨터에서 새로 그려요. 열어 둔 창과 바탕화면은 찍지 않아요.</p>
    <fieldset>
      <label>검수할 화면<select name="view">${Object.entries(views).map(([v,[name]]) => `<option value="${v}">${name}</option>`).join('')}</select></label>
      <label>화면 크기<select name="screen">${Object.entries(screens).map(([v,[w,h,name]]) => `<option value="${v}">${name} · ${w} × ${h}</option>`).join('')}</select></label>
      <div class="lab-grid">
        <label>확대 비율<select name="zoom">${zooms.map(z => `<option value="${z}">${z}%</option>`).join('')}</select></label>
        <label>화면 모드<select name="theme"><option value="light">라이트</option><option value="dark">다크</option></select></label>
      </div>
      <button class="lab-primary" id="qa-render">미리보기 및 자동 비교</button>
    </fieldset>
    <p role="status" aria-live="polite"></p>
    <div id="qa-result" hidden>
      <div class="lab-grid"><button id="qa-current">현재 화면</button><button id="qa-before">기준 화면</button></div>
      <button id="qa-diff">변경점 보기</button>
      <button id="qa-image"><canvas></canvas>클릭해서 크게 보기</button>
      <button id="qa-save">현재 화면을 기준으로 저장</button>
      <div id="qa-replace" hidden>기존 기준을 현재 화면으로 바꿀까요?
        <div class="lab-row"><button id="qa-cancel">취소</button><button id="qa-yes">기준 교체</button></div></div>
    </div>
    <details><summary>처음 비교하는 방법</summary>
      <ol><li>가상 시간을 고정하고 저장 지점을 하나 만드세요.</li><li>미리보기를 만든 뒤 기준으로 저장하세요.</li>
      <li>코드가 바뀐 뒤 같은 상태와 조건으로 다시 미리보기를 누르세요. 달라진 점을 분홍색으로 표시해요.</li></ol>
      <p>언어·화면·크기·확대 비율·모드별로 기준을 따로 보관해요. 날짜나 기록이 달라져도 차이가 나요. 기본 설정으로 새로 연 화면을 비교해요.</p>
    </details>
  </section>
  <section><h2>긴 입력과 혼합 문자</h2>
    <p>30자 닉네임, 2,000자 문장, 여러 언어와 이모지, 긴 메모와 태그 300개를 한 번에 준비해요. 다음 화면에서 교체를 확인하기 전까지 기록은 그대로예요.</p>
    <button id="qa-stress">검수용 사용자 설정 열기</button>
  </section>`;
  const status = get('#lab-review [role=status]');
  const field = get('#lab-review fieldset');
  const canvas = get('#qa-image canvas');
  const result = get('#qa-result');
  const viewer = document.createElement('dialog');
  viewer.id = 'qa-viewer';
  viewer.innerHTML = '<div><button>원본 크기</button><button>닫기</button></div><section><canvas></canvas></section>';
  document.body.append(viewer);
  const [zoom, close] = viewer.querySelectorAll('button');
  const big = viewer.querySelector('canvas');
  close.onclick = () => viewer.close();
  viewer.onkeydown = e => e.stopPropagation();
  zoom.onclick = () => { zoom.textContent = big.classList.toggle('actual') ? '화면에 맞춤' : '원본 크기'; };
  get('#qa-image').onclick = () => {
    big.width = canvas.width;
    big.height = canvas.height;
    big.classList.remove('actual');
    zoom.textContent = '원본 크기';
    big.getContext('2d').drawImage(canvas, 0, 0);
    viewer.showModal();
  };
  viewer.onclose = () => { big.width = 0; };
  get('#qa-stress').onclick = stress;
  let id, current, before, diff;
  function show(img) {
    canvas.width = img.width;
    canvas.height = img.height;
    canvas.getContext('2d').putImageData(img, 0, 0);
  }
  function reset() {
    result.hidden = true;
    status.textContent = '';
    get('#qa-replace').hidden = true;
    get('#qa-save').hidden = false;
    current = before = diff = id = null;
    canvas.width = 0;
  }
  field.onchange = reset;
  async function request(action) {
    const params = Object.fromEntries([...field.querySelectorAll('select')].map(s => [s.name, s.value]));
    const r = await fetch('/api/lab/check', { method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ ...params, zoom: Number(params.zoom), action, id }) });
    if (action === 'before' && r.status === 404) return null;
    if (!r.ok) throw Error(await r.text());
    if (action === 'save') return;
    if (action === 'preview') id = r.headers.get('x-lab-shot');
    const bitmap = await createImageBitmap(await r.blob());
    try {
      const temp = document.createElement('canvas');
      temp.width = bitmap.width; temp.height = bitmap.height;
      const ctx = temp.getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      return ctx.getImageData(0, 0, temp.width, temp.height);
    } finally { bitmap.close(); }
  }
  function buttons() {
    get('#qa-before').disabled = !before;
    get('#qa-diff').disabled = !diff;
  }
  get('#qa-render').onclick = async () => {
    reset();
    field.disabled = true;
    status.textContent = '화면을 준비하고 있어요…';
    try {
      current = await withSavedNotes(() => request('preview'));
      before = await request('before');
      result.hidden = false;
      show(current);
      if (!before) status.textContent = '첫 미리보기예요. 아래에서 기준으로 저장하세요.';
      else if (before.width !== current.width || before.height !== current.height) status.textContent = '기준 크기가 달라 비교할 수 없어요. 기준을 교체하세요.';
      else {
        diff = new ImageData(current.width, current.height);
        const n = comparePixels(before.data, current.data, diff.data);
        status.textContent = n ? `달라진 픽셀 ${n.toLocaleString('ko-KR')}개 · 전체의 ${(100*n/(current.width*current.height)).toFixed(3)}%. 분홍색 부분을 확인하세요.` : '기준과 비교해 달라진 부분이 없어요.';
        if (n) show(diff);
      }
    } catch (e) { status.textContent = e.message; }
    finally { field.disabled = false; buttons(); }
  };
  get('#qa-current').onclick = () => show(current);
  get('#qa-before').onclick = () => show(before);
  get('#qa-diff').onclick = () => show(diff);
  function ask(value) {
    get('#qa-replace').hidden = !value;
    get('#qa-save').hidden = value;
  }
  async function save() {
    field.disabled = true;
    get('#qa-save').disabled = get('#qa-yes').disabled = true;
    try {
      await request('save');
      before = current;
      diff = null;
      show(current);
      buttons();
      status.textContent = '기준을 저장했어요. 같은 조건으로 다시 미리보기를 누르면 자동 비교해요.';
    } catch (e) { status.textContent = e.message; }
    finally { field.disabled = get('#qa-save').disabled = get('#qa-yes').disabled = false; ask(false); }
  }
  get('#qa-save').onclick = () => before ? ask(true) : save();
  get('#qa-cancel').onclick = () => ask(false);
  get('#qa-yes').onclick = save;
}
