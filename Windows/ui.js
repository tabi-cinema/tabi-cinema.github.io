'use strict';
// 見た目の補助: セレクトを押しやすいボタン(セグメント)で操作できるようにする。
// 値はもとの <select> に入れ、change イベントを出すので、app.js の処理はそのまま動く。
(() => {
  const segments = [];
  function segment(select) {
    const group = document.createElement('div');
    group.className = 'segmented';
    group.setAttribute('role', 'radiogroup');
    const labelled = select.getAttribute('aria-labelledby');
    if (labelled) group.setAttribute('aria-labelledby', labelled);
    const buttons = [...select.options].map(option => {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('role', 'radio');
      button.textContent = option.textContent;
      button.dataset.value = option.value;
      button.onclick = () => {
        if (select.disabled || select.value === option.value) return;
        select.value = option.value;
        select.dispatchEvent(new Event('change', {bubbles: true}));
        sync();
      };
      group.append(button);
      return button;
    });
    function sync() {
      for (const button of buttons) {
        const on = button.dataset.value === select.value;
        button.setAttribute('aria-checked', on);
        // 端末が対応しない選択肢(画質など)は押せないようにする
        button.disabled = select.querySelector('option[value="' + button.dataset.value + '"]')?.disabled ?? false;
        button.tabIndex = on ? 0 : -1;
      }
    }
    group.onkeydown = event => {
      const step = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1}[event.key];
      if (!step) return;
      event.preventDefault();
      const index = buttons.findIndex(button => button.dataset.value === select.value);
      const next = buttons[(index + step + buttons.length) % buttons.length];
      next.click();
      next.focus();
    };
    select.classList.add('visually-hidden');
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');
    select.after(group);
    select.addEventListener('change', sync);
    segments.push(sync);
    sync();
  }
  for (const id of ['template', 'aspect', 'seconds', 'quality']) {
    const select = document.getElementById(id);
    if (select) segment(select);
  }
  // app.js が値を直接書き換える場面(完了・縦横の作り直し)に合わせて表示を戻す
  const settings = document.getElementById('settings');
  const preview = document.getElementById('preview');
  const refresh = () => segments.forEach(sync => sync());
  const observer = new MutationObserver(refresh);
  for (const section of [settings, preview]) {
    if (section) observer.observe(section, {attributes: true, attributeFilter: ['hidden']});
  }
})();
