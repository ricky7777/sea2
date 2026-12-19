// 讀音：繁體文字 → [[字, 注音], ...]
// 1. 繁轉簡（只為了讓 pinyin-pro 判斷破音字，顯示仍用繁體）
// 2. pinyin-pro 依詞判斷讀音（不做變調，台灣課本標本調）
// 3. 套用台灣讀音修正表 data/tw.json
// 需要先載入 pinyin-pro（全域 pinyinPro）。
(function () {
  const I = { b:'ㄅ',p:'ㄆ',m:'ㄇ',f:'ㄈ',d:'ㄉ',t:'ㄊ',n:'ㄋ',l:'ㄌ',g:'ㄍ',k:'ㄎ',h:'ㄏ',j:'ㄐ',q:'ㄑ',x:'ㄒ',zh:'ㄓ',ch:'ㄔ',sh:'ㄕ',r:'ㄖ',z:'ㄗ',c:'ㄘ',s:'ㄙ' };
  const F = { a:'ㄚ',o:'ㄛ',e:'ㄜ',ê:'ㄝ',ai:'ㄞ',ei:'ㄟ',ao:'ㄠ',ou:'ㄡ',an:'ㄢ',en:'ㄣ',ang:'ㄤ',eng:'ㄥ',ong:'ㄨㄥ',er:'ㄦ',
              i:'ㄧ',ia:'ㄧㄚ',io:'ㄧㄛ',ie:'ㄧㄝ',iai:'ㄧㄞ',iao:'ㄧㄠ',iu:'ㄧㄡ',ian:'ㄧㄢ',in:'ㄧㄣ',iang:'ㄧㄤ',ing:'ㄧㄥ',iong:'ㄩㄥ',
              u:'ㄨ',ua:'ㄨㄚ',uo:'ㄨㄛ',uai:'ㄨㄞ',ui:'ㄨㄟ',uan:'ㄨㄢ',un:'ㄨㄣ',uang:'ㄨㄤ',ueng:'ㄨㄥ',
              v:'ㄩ',ve:'ㄩㄝ',van:'ㄩㄢ',vn:'ㄩㄣ' };
  const Y = { yi:'i',ya:'ia',yo:'io',ye:'ie',yai:'iai',yao:'iao',you:'iu',yan:'ian',yin:'in',yang:'iang',ying:'ing',yong:'iong',
              yu:'v',yue:'ve',yuan:'van',yun:'vn',
              wu:'u',wa:'ua',wo:'uo',wai:'uai',wei:'ui',wan:'uan',wen:'un',wang:'uang',weng:'ueng' };
  const TONE = { 0:'˙', 5:'˙', 1:'', 2:'ˊ', 3:'ˇ', 4:'ˋ' };
  const INITS = ['zh','ch','sh','b','p','m','f','d','t','n','l','g','k','h','j','q','x','r','z','c','s'];

  // 'zhang3' → 'ㄓㄤˇ'；不是拼音就回傳 null
  function toZhuyin(py) {
    const m = /^([a-zü]+)([0-5])$/.exec(py);
    if (!m) return null;
    let s = m[1].replace(/ü/g, 'v'), tone = TONE[m[2]];
    if (s === 'ng' || s === 'n' || s === 'm') return null;
    let ini = '', fin;
    if (Y[s]) fin = Y[s];
    else {
      ini = INITS.find(k => s.startsWith(k)) || '';
      fin = s.slice(ini.length);
      if ('jqx'.includes(ini) && ini) fin = fin.replace(/^u/, 'v');
      if (fin === 'ue') fin = 've';
      if (fin === 'i' && ['zh','ch','sh','r','z','c','s'].includes(ini)) fin = '';
    }
    if (fin && !F[fin]) return null;
    return (I[ini] || '') + (fin ? F[fin] : '') + tone;
  }

  let t2s = {}, tw = { words: {}, chars: {} }, wordList = [];
  async function init(base = '') {
    const [a, b] = await Promise.all([
      fetch(base + 'data/t2s.json').then(r => r.json()),
      fetch(base + 'data/tw.json').then(r => r.json()),
    ]);
    t2s = a; tw = b;
    t2s['著'] = '着'; // 「吹著」才會念ㄓㄜ˙；「著名」等由 tw.json 修正
    wordList = Object.keys(tw.words).sort((x, y) => y.length - x.length);
  }

  const isHan = c => /\p{Script=Han}/u.test(c);

  function annotate(text) {
    const chars = [...text];
    const out = chars.map(c => [c, '']);
    // 每一段連續的中文分開查，標點自然就是斷句
    for (let i = 0; i < chars.length;) {
      if (!isHan(chars[i])) { i++; continue; }
      let j = i;
      while (j < chars.length && isHan(chars[j])) j++;
      const simp = chars.slice(i, j).map(c => t2s[c] || c).join('');
      const py = pinyinPro.pinyin(simp, { type: 'array', toneType: 'num', toneSandhi: false });
      for (let k = i; k < j; k++) out[k][1] = toZhuyin(py[k - i]) || '';
      i = j;
    }
    // 台灣讀音：先詞後字
    const covered = new Array(chars.length).fill(false);
    for (const w of wordList) {
      let from = 0, idx;
      while ((idx = text.indexOf(w, from)) >= 0) {
        const ci = [...text.slice(0, idx)].length, len = [...w].length;
        if (!covered.slice(ci, ci + len).some(Boolean)) {
          const rs = tw.words[w].split(' ');
          for (let i = 0; i < len; i++) { out[ci + i][1] = rs[i]; covered[ci + i] = true; }
        }
        from = idx + w.length;
      }
    }
    out.forEach((p, i) => { if (!covered[i] && tw.chars[p[0]]) p[1] = tw.chars[p[0]]; });
    return out;
  }

  window.Reading = { init, annotate, toZhuyin };
})();
