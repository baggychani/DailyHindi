import { screens, views, zooms, comparePixels } from './lab-checks.js';

const themes = { light: '라이트', dark: '다크' };

// 화면 검수: 조건 하나 또는 "전체"(화면 5개 × 라이트·다크)를 한 번에 그려 기준과 비교.
// 여러 장일 때는 PNG만 보관하고 픽셀(ImageData)은 고른 한 장만 풀어 둠 (큰 모니터 10장이면 수백 MB라서)
export function reviewTools(get, headers, withSavedNotes, stress) {
  const root = get('#lab-review');
  root.innerHTML = `<section><h2>화면 크기와 변경점 확인</h2>
    <p>학습 언어를 선택한 뒤 사용하세요. 선택한 화면만 이 컴퓨터에서 새로 그려요. 열어 둔 창과 바탕화면은 찍지 않아요.</p>
    <fieldset>
      <label>검수할 화면<select name="view"><option value="all">전체</option>${Object.entries(views).map(([v,[name]]) => `<option value="${v}">${name}</option>`).join('')}</select></label>
      <label>화면 크기<select name="screen">${Object.entries(screens).map(([v,[w,h,name]]) => `<option value="${v}">${name} · ${w} × ${h}</option>`).join('')}</select></label>
      <div class="lab-grid">
        <label>확대 비율<select name="zoom">${zooms.map(z => `<option value="${z}">${z}%</option>`).join('')}</select></label>
        <label>화면 모드<select name="theme"><option value="both">라이트·다크</option>${Object.entries(themes).map(([v, name]) => `<option value="${v}">${name}</option>`).join('')}</select></label>
      </div>
      <button class="lab-primary" id="qa-render">미리보기 및 자동 비교</button>
    </fieldset>
    <p role="status" aria-live="polite"></p>
    <div id="qa-batch" hidden>
      <div id="qa-list"></div>
      <button id="qa-all">모두 기준으로 저장</button>
      <div id="qa-all-replace" hidden><span></span>
        <div class="lab-row"><button id="qa-all-cancel">취소</button><button id="qa-all-yes">모두 저장</button></div></div>
    </div>
    <div id="qa-result" hidden>
      <b id="qa-name"></b>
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
  const batch = get('#qa-batch');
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

  // items: { view, theme, label, id, cur: Blob, before: Blob|null, count, size, error }
  let items = [], active = null, current = null, before = null, diff = null;
  const num = n => n.toLocaleString('ko-KR');
  const busy = value => { field.disabled = value; for (const b of root.querySelectorAll('#qa-batch button, #qa-result button')) b.disabled = value; };
  function show(img) {
    canvas.width = img.width;
    canvas.height = img.height;
    canvas.getContext('2d').putImageData(img, 0, 0);
  }
  function reset() {
    items = [];
    active = current = before = diff = null;
    result.hidden = batch.hidden = true;
    status.textContent = '';
    get('#qa-replace').hidden = get('#qa-all-replace').hidden = true;
    get('#qa-save').hidden = get('#qa-all').hidden = false;
    canvas.width = 0;
  }
  field.onchange = reset;

  async function call(action, item) {
    const p = Object.fromEntries([...field.querySelectorAll('select')].map(s => [s.name, s.value]));
    const r = await fetch('/api/lab/check', { method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ screen: p.screen, zoom: Number(p.zoom), view: item.view, theme: item.theme, action, id: item.id }) });
    if (action === 'before' && r.status === 404) return null;
    if (!r.ok) throw Error(await r.text());
    return r;
  }
  async function pixels(blob) {
    const bitmap = await createImageBitmap(blob);
    try {
      const temp = document.createElement('canvas');
      temp.width = bitmap.width; temp.height = bitmap.height;
      const ctx = temp.getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      return ctx.getImageData(0, 0, temp.width, temp.height);
    } finally { bitmap.close(); }
  }
  /** a: 현재, b: 기준 → { count, size, diff } */
  function compare(a, b) {
    if (!b) return {};
    if (a.width !== b.width || a.height !== b.height) return { size: true };
    const d = new ImageData(a.width, a.height);
    return { count: comparePixels(b.data, a.data, d.data), diff: d };
  }
  const changed = item => !!item.count || !!item.size;
  const stateOf = item => item.error ? '실패' : !item.before ? '기준 없음' : item.size ? '크기 다름' : item.count ? '달라짐 ' + num(item.count) : '같음';

  function drawList() {
    get('#qa-list').replaceChildren(...items.map(item => {
      const b = document.createElement('button');
      b.className = 'qa-item';
      b.classList.toggle('changed', changed(item));
      b.classList.toggle('failed', !!item.error);
      b.setAttribute('aria-pressed', String(item === active));
      b.disabled = !item.cur;
      b.append(Object.assign(document.createElement('span'), { textContent: item.label }),
        Object.assign(document.createElement('b'), { textContent: stateOf(item) }));
      b.onclick = () => open(item);
      return b;
    }));
    const saved = items.filter(i => i.cur);
    get('#qa-all').disabled = field.disabled || !saved.length || saved.every(i => i.before && !changed(i));
  }
  function buttons() {
    get('#qa-before').disabled = !before;
    get('#qa-diff').disabled = !diff;
  }
  async function open(item) {
    active = item;
    get('#qa-name').textContent = items.length > 1 ? item.label : '';
    get('#qa-replace').hidden = true;
    get('#qa-save').hidden = false;
    current = await pixels(item.cur);
    before = item.before ? await pixels(item.before) : null;
    ({ diff = null } = compare(current, before));
    result.hidden = false;
    show(item.count ? diff : current);
    buttons();
    if (items.length > 1) drawList();
  }

  get('#qa-render').onclick = async () => {
    reset();
    const p = Object.fromEntries([...field.querySelectorAll('select')].map(s => [s.name, s.value]));
    const list = (p.view === 'all' ? Object.keys(views) : [p.view]).flatMap(view =>
      (p.theme === 'both' ? Object.keys(themes) : [p.theme]).map(theme => ({ view, theme, label: views[view][0] + ' · ' + themes[theme] })));
    busy(true);
    try {
      await withSavedNotes(async () => {});
      for (const [i, item] of list.entries()) {
        status.textContent = list.length > 1 ? `화면 준비 중 ${i + 1}/${list.length}…` : '화면을 준비하고 있어요…';
        try {
          const r = await call('preview', item);
          item.id = r.headers.get('x-lab-shot');
          item.cur = await r.blob();
          item.before = await call('before', item).then(b => b && b.blob());
          const res = compare(await pixels(item.cur), item.before && await pixels(item.before));
          item.count = res.count;
          item.size = res.size;
        } catch (e) {
          item.error = e.message;
          if (list.length === 1) throw e;
        }
        items.push(item);
        if (list.length > 1) { batch.hidden = false; drawList(); }
      }
      if (list.length === 1) {
        const [item] = items;
        await open(item);
        status.textContent = !item.before ? '첫 미리보기예요. 아래에서 기준으로 저장하세요.'
          : item.size ? '기준 크기가 달라 비교할 수 없어요. 기준을 교체하세요.'
          : item.count ? `달라진 픽셀 ${num(item.count)}개 · 전체의 ${(100 * item.count / (current.width * current.height)).toFixed(3)}%. 분홍색 부분을 확인하세요.`
          : '기준과 비교해 달라진 부분이 없어요.';
      } else {
        const count = test => items.filter(test).length;
        status.textContent = [`${items.length}개 화면`, `달라짐 ${count(changed)}`, `기준 없음 ${count(i => i.cur && !i.before)}`,
          `같음 ${count(i => i.before && !changed(i) && !i.error)}`, count(i => i.error) ? `실패 ${count(i => i.error)}` : '']
          .filter(Boolean).join(' · ') + (items.find(i => i.error) ? '\n' + items.find(i => i.error).error : '');
        const first = items.find(changed) || items.find(i => i.cur);
        if (first) await open(first);
      }
    } catch (e) { status.textContent = e.message; }
    finally { busy(false); buttons(); if (list.length > 1) drawList(); }
  };
  get('#qa-current').onclick = () => show(current);
  get('#qa-before').onclick = () => show(before);
  get('#qa-diff').onclick = () => show(diff);

  // 기준 저장: 고른 한 장
  async function saveItem(item) {
    await call('save', item);
    item.before = item.cur;
    item.count = 0;
    item.size = false;
  }
  function ask(value) {
    get('#qa-replace').hidden = !value;
    get('#qa-save').hidden = value;
  }
  async function save() {
    busy(true);
    try {
      await saveItem(active);
      before = current;
      diff = null;
      show(current);
      status.textContent = items.length > 1 ? `${active.label} 기준을 저장했어요.` : '기준을 저장했어요. 같은 조건으로 다시 미리보기를 누르면 자동 비교해요.';
    } catch (e) { status.textContent = e.message; }
    finally { busy(false); ask(false); buttons(); if (items.length > 1) drawList(); }
  }
  get('#qa-save').onclick = () => active?.before ? ask(true) : save();
  get('#qa-cancel').onclick = () => ask(false);
  get('#qa-yes').onclick = save;

  // 기준 저장: 전체 (이미 있는 기준을 바꾸면 한 번 묻기)
  const allAsk = value => { get('#qa-all-replace').hidden = !value; get('#qa-all').hidden = value; };
  async function saveAll() {
    busy(true);
    let n = 0;
    try {
      for (const item of items) if (item.cur && (!item.before || changed(item))) { await saveItem(item); n++; }
      status.textContent = `기준 ${num(n)}개를 저장했어요.`;
      if (active) await open(active);
    } catch (e) { status.textContent = e.message; }
    finally { busy(false); allAsk(false); buttons(); drawList(); }
  }
  get('#qa-all').onclick = () => {
    const replace = items.filter(i => i.cur && i.before && changed(i)).length;
    if (!replace) return saveAll();
    get('#qa-all-replace span').textContent = `기준 ${num(replace)}개를 현재 화면으로 바꿀까요?`;
    allAsk(true);
  };
  get('#qa-all-cancel').onclick = () => allAsk(false);
  get('#qa-all-yes').onclick = saveAll;
}
