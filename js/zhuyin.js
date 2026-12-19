// 注音顯示：每個字右側直排注音，聲調在右上，輕聲在上方。
// 用法：Zhuyin.render(容器, [['風','ㄈㄥ'], ['嘩','ㄏㄨㄚ'], ['，',''], ...])
// 讀音字串最後一個字元若是 ˊˇˋ˙ 就當成聲調。
(function () {
  const TONES = 'ˊˇˋ˙';
  // 聲調符號自己畫：字型裡的 ˊˇˋ˙ 太細太小，小朋友看不清楚
  const SVG = {
    'ˊ': '<path d="M2 9 L8.5 1"/>',
    'ˇ': '<path d="M1.5 2 L5 8.5 L8.5 2"/>',
    'ˋ': '<path d="M1.5 1 L8 9"/>',
    '˙': '<circle cx="5" cy="5" r="3" fill="currentColor" stroke="none"/>',
  };
  const svg = t => `<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${SVG[t]}</svg>`;

  const css = `
  .zy { font-family: "Noto Sans TC", "PingFang TC", system-ui, sans-serif; line-height: 1.9; }
  .zy-c { display: inline-flex; align-items: center; margin-right: .4em; vertical-align: middle; }
  .zy-h { font-size: 1em; }
  .zy-p { display: inline-flex; flex-direction: column; align-items: center; justify-content: center;
          font-size: .36em; line-height: 1.02; width: 1.1em; margin-left: .06em; margin-right: .6em; position: relative; }
  .zy-p span { display: block; position: relative; }
  .zy-p .zy-t { position: absolute; left: 100%; top: -.1em; width: .62em; height: .62em; margin-left: .04em; }
  .zy-l { display: block; width: .5em; height: .5em; margin-bottom: .08em; }
  .zy-t svg, .zy-l svg { display: block; width: 100%; height: 100%; overflow: visible; }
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
      const l = document.createElement('span'); l.className = 'zy-l'; l.innerHTML = svg('˙'); l.title = '輕聲'; wrap.appendChild(l);
    }
    const syms = [...reading];
    syms.forEach((s, i) => {
      const el = document.createElement('span'); el.textContent = s;
      if (i === syms.length - 1 && tone && tone !== '˙') {
        const t = document.createElement('span'); t.className = 'zy-t'; t.innerHTML = svg(tone); el.appendChild(t);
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
