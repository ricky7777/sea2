// 注音顯示：每個字右側直排注音，聲調在右上，輕聲在上方。
// 用法：Zhuyin.render(容器, [['風','ㄈㄥ'], ['嘩','ㄏㄨㄚ'], ['，',''], ...])
// 讀音字串最後一個字元若是 ˊˇˋ˙ 就當成聲調。
(function () {
  const TONES = 'ˊˇˋ˙';

  const css = `
  .zy { font-family: "Noto Sans TC", "PingFang TC", system-ui, sans-serif; line-height: 1.9; }
  .zy-c { display: inline-flex; align-items: center; margin-right: .4em; vertical-align: middle; }
  .zy-h { font-size: 1em; }
  .zy-p { display: inline-flex; flex-direction: column; align-items: center; justify-content: center;
          font-size: .36em; line-height: 1.02; width: 1.1em; margin-left: .06em; position: relative; }
  .zy-p span { display: block; position: relative; }
  .zy-t { position: absolute; left: 92%; top: -.45em; font-size: 1em; }
  .zy-l { display: block; font-size: .9em; line-height: .7; }
  .zy-x { margin-right: .4em; vertical-align: middle; }`;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  function syllable(reading) {
    const wrap = document.createElement('span');
    wrap.className = 'zy-p';
    let tone = '';
    if (reading && TONES.includes(reading.at(-1))) { tone = reading.at(-1); reading = reading.slice(0, -1); }
    if (tone === '˙') {
      const l = document.createElement('span'); l.className = 'zy-l'; l.textContent = '˙'; wrap.appendChild(l);
    }
    const syms = [...reading];
    syms.forEach((s, i) => {
      const el = document.createElement('span'); el.textContent = s;
      if (i === syms.length - 1 && tone && tone !== '˙') {
        const t = document.createElement('span'); t.className = 'zy-t'; t.textContent = tone; el.appendChild(t);
      }
      wrap.appendChild(el);
    });
    return wrap;
  }

  function render(container, pairs) {
    container.classList.add('zy');
    container.textContent = '';
    for (const [ch, reading] of pairs) {
      if (!reading) {
        const x = document.createElement('span'); x.className = 'zy-x'; x.textContent = ch; container.appendChild(x);
        continue;
      }
      const c = document.createElement('span'); c.className = 'zy-c';
      const h = document.createElement('span'); h.className = 'zy-h'; h.textContent = ch;
      c.append(h, syllable(reading));
      container.appendChild(c);
    }
  }

  // 方便手寫資料：parse('風:ㄈㄥ 嘩:ㄏㄨㄚ ，')
  function parse(src) {
    return src.trim().split(/\s+/).map(tok => {
      const i = tok.indexOf(':');
      return i < 0 ? [tok, ''] : [tok.slice(0, i), tok.slice(i + 1)];
    });
  }

  window.Zhuyin = { render, parse };
})();
