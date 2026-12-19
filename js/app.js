// 大航海 × 注音小幫手：模擬器 + 畫面文字辨識 + 注音 + 滑鼠指字小卡
(() => {
const $ = id => document.getElementById(id);
const GAME_NAME = 'daikoukai2';   // 固定名稱：存檔跟著它，不跟 ROM 檔名
const OCR_SCALE = 2;

// ---------- 小工具：IndexedDB（存 ROM、辨識紀錄、字典快取；localStorage 只有約 5 MB，放不下） ----------
const idb = (() => {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('sea2', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => { dbp = null; rej(r.error); };
  }));
  const tx = async (mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction('kv', mode), s = t.objectStore('kv'), r = fn(s);
      t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error);
    });
  };
  return { get: k => tx('readonly', s => s.get(k)), put: (k, v) => tx('readwrite', s => s.put(v, k)) };
})();

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (err) { console.warn('localStorage 存不下', k, err); } },
};

// 比較大、常常改的資料（辨識紀錄、字典快取）：先改記憶體裡的，1 秒後一次寫進 IndexedDB
const saveLater = (() => {
  const timers = {}, getters = {};
  const write = key => { clearTimeout(timers[key]); delete timers[key];
    idb.put(key, getters[key]()).catch(err => console.warn('存不進 IndexedDB', key, err)); };
  // 關網頁或切到別的分頁時，還沒寫的馬上寫
  const flush = () => Object.keys(timers).forEach(write);
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  return (key, get) => {
    getters[key] = get;
    clearTimeout(timers[key]);
    timers[key] = setTimeout(() => write(key), 1000);
  };
})();
// 從舊版的 localStorage 搬到 IndexedDB（只做一次）
async function loadBig(key, def) {
  let v = await idb.get(key).catch(() => undefined);
  const old = localStorage.getItem(key);
  if (old !== null) {
    if (v === undefined) { try { v = JSON.parse(old); await idb.put(key, v); } catch {} }
    localStorage.removeItem(key);
  }
  return v ?? def;
}

// ---------- 右側文字大小（暫時可調，確定後再固定） ----------
{
  const sel = $('fontSize'), apply = v => { $('lines').style.fontSize = v + 'px'; };
  sel.value = String(store.get('sea2.fontSize', 34));
  if (!sel.value) sel.value = '34';
  apply(sel.value);
  sel.addEventListener('change', () => { apply(sel.value); store.set('sea2.fontSize', +sel.value); });
}

// ---------- 狀態 ----------
let s2t = {}, sharedGlyphs = {};
let memory = store.get('sea2.glyphs', {});   // 這台電腦修正過的字：hash → 字
let log = [];                                // 不確定的字，匯出給 Claude 用（IndexedDB 'sea2.log'，開始時載入）
const saveLog = () => saveLater('sea2.log', () => log);
let current = null;                          // 最近一次辨識結果
let busy = false, lastCls = null, ocrCls = null, emuReady = false;
const status = t => { $('status').textContent = t; };

// ---------- 模擬器 ----------
function startEmu(blob, name, fromCache) {
  $('pickLabel').style.display = 'none';
  $('startHint').textContent = fromCache
    ? `已記住 ROM：${name}。按畫面中間的開始鍵就能玩。遊戲進度每 30 秒自動存到這台電腦。`
    : '遊戲進度每 30 秒自動存到這台電腦。';
  Object.assign(window, {
    EJS_player: '#game',
    EJS_core: 'segaMD',
    EJS_gameName: GAME_NAME,
    EJS_gameUrl: blob,
    EJS_pathtodata: 'https://cdn.emulatorjs.org/4.2.3/data/',
    EJS_startOnLoaded: !fromCache,   // 從快取開啟時要讓使用者按一下（瀏覽器規定要按過才能出聲）
    EJS_language: 'zh-TW',
    EJS_paths: { 'zh-TW': new URL('data/ejs-zh-TW.json', location.href).href },  // 模擬器介面用繁體（從官方簡體檔轉的）
    EJS_defaultOptions: { 'save-save-interval': '30' },
    EJS_onGameStart: () => { emuReady = true; $('scanBtn').disabled = false; status('遊戲開始了'); keepControls(); loop(); },
  });
  // 手把／按鍵設定：自己再備份一份，下次開機當成預設值
  const savedControls = store.get('sea2.controls', null);
  if (savedControls) window.EJS_defaultControls = savedControls;
  const s = document.createElement('script');
  s.src = EJS_pathtodata + 'loader.js';
  document.body.appendChild(s);
}

// 每 3 秒檢查一次按鍵設定有沒有改，有改就存起來；關網頁前也存一次
function keepControls() {
  const save = () => {
    try {
      const c = window.EJS_emulator && EJS_emulator.controls;
      if (!c) return;
      const j = JSON.stringify(c);
      if (j !== localStorage.getItem('sea2.controls')) localStorage.setItem('sea2.controls', j);
    } catch (err) { console.warn(err); }
  };
  setInterval(save, 3000);
  addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', save);
}

$('rom').addEventListener('change', async e => {
  const f = e.target.files[0];
  if (!f) return;
  const swapping = !!window.EJS_player;   // 模擬器已經在跑：換 ROM 要等存好再重新整理，不能同時開兩個
  if (swapping) status('換 ROM 中…');
  try { await idb.put('rom', { name: f.name, blob: f }); }
  catch (err) { console.warn('ROM 沒有存起來', err); if (swapping) { status('新的 ROM 存不起來，沒有換'); return; } }
  if (swapping) location.reload();
  else startEmu(f, f.name, false);
});
$('changeRom').onclick = () => { $('menu').hidden = true; $('rom').click(); };

// ---------- 取畫面（遊戲原生解析度） ----------
async function grab() {
  const gm = window.EJS_emulator && EJS_emulator.gameManager;
  if (!gm) return null;
  const png = await Promise.race([gm.screenshot(), new Promise(r => setTimeout(() => r(null), 1500))]);
  if (!png) return null;
  const bmp = await createImageBitmap(new Blob([png], { type: 'image/png' }));
  const c = new OffscreenCanvas(bmp.width, bmp.height), x = c.getContext('2d');
  x.drawImage(bmp, 0, 0);
  const img = x.getImageData(0, 0, bmp.width, bmp.height);
  return { w: img.width, h: img.height, data: img.data };
}

// 畫面「文字指紋」：每個點分成很暗／很亮／其他。字通常是很暗或很亮，海浪、草地多半是中間色。
function classes(f) {
  const n = f.w * f.h, c = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const l = f.data[i * 4] * .3 + f.data[i * 4 + 1] * .59 + f.data[i * 4 + 2] * .11;
    c[i] = l < 70 ? 1 : l > 200 ? 2 : 0;
  }
  return c;
}
// 兩個畫面有多少比例的點不一樣（閃爍的游標、小動畫只會差一點點）
function diff(a, b) {
  if (!a || !b || a.length !== b.length) return 1;
  let d = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++;
  return d / a.length;
}
const SAME = 0.004;

// ---------- 辨識（Web Worker） ----------
const worker = new Worker('js/ocr-worker.js?v=11');
let reqId = 0; const pending = {};
worker.onmessage = e => { const p = pending[e.data.id]; delete pending[e.data.id]; p && p(e.data); };
function ocr(f) {
  return new Promise(res => {
    const id = ++reqId; pending[id] = res;
    const copy = new Uint8ClampedArray(f.data);
    worker.postMessage({ id, width: f.w, height: f.h, data: copy.buffer, scale: OCR_SCALE }, [copy.buffer]);
  });
}

async function runOCR(f, cls) {
  busy = true;
  status('辨識中…');
  try {
    const r = await ocr(f);
    if (r.error) { status('辨識失敗：' + r.error); return; }
    const next = { w: f.w, h: f.h, lines: postprocess(r.lines, f) };
    apply(next, cls);
    const n = next.lines.length;
    status(n ? `看到 ${n} 行字（${(r.ms / 1000).toFixed(1)} 秒）` : '這個畫面沒有字');
  } finally { busy = false; }
}

// 套用辨識結果；字沒變就不要打斷正在看的小卡
const allText = c => c ? c.lines.map(lineText).join('\n') : '';
function apply(next, cls) {
  ocrCls = cls;
  if (current && allText(current) === allText(next)) return;
  current = next;
  if (!cardPinned) hideCard();
  hoverKey = ''; $('overlay').textContent = '';
  render();
}

async function loop() {
  for (;;) {
    await new Promise(r => setTimeout(r, 600));
    if (!emuReady || busy || document.hidden || !$('autoChk').checked) continue;
    try {
      const f = await grab();
      if (!f) continue;
      const cls = classes(f);
      // 畫面停住了（跟 0.6 秒前幾乎一樣），而且跟上次辨識的畫面不一樣 → 辨識
      if (diff(cls, lastCls) < SAME && diff(cls, ocrCls) >= SAME) await runOCR(f, cls);
      lastCls = cls;
    } catch (err) { console.warn(err); }
  }
}

$('scanBtn').onclick = async () => {
  if (busy) return;
  const f = await grab();
  if (f) await runOCR(f, classes(f));
};

// ---------- 辨識結果整理：簡轉繁、切字格、字形指紋、套用修正 ----------
const isHan = c => /\p{Script=Han}/u.test(c);

function postprocess(lines, f) {
  const out = [];
  for (const L of lines) {
    if (!L.chars.length) continue;
    const hasHan = L.chars.some(c => isHan(c.ch));
    const avg = L.chars.reduce((a, c) => a + c.score, 0) / L.chars.length;
    if (!hasHan || avg < 0.5) continue;  // 不像文字的就跳過
    const ink = inkMask(f, L);
    const centers = L.chars.map(c => c.x);
    const diffs = centers.slice(1).map((x, i) => x - centers[i]).sort((a, b) => a - b);
    const P = diffs.length ? diffs[diffs.length >> 1] : L.h;
    const chars = L.chars.map((c, i) => {
      let x0 = c.x - P / 2, x1 = c.x + P / 2;
      x0 = snap(ink, x0, P / 4); x1 = snap(ink, x1, P / 4);
      const g = glyph(ink, x0, x1);
      let ch = s2t[c.ch] || c.ch;
      const known = g && (memory[g.hash] || sharedGlyphs[g.hash]);
      if (known) ch = known;
      if (!known && c.score < 0.6 && g) remember(g, ch, c.score, L);
      // 候選字：模擬器的第一名（如果被修正蓋掉）＋辨識的其他名次，轉成繁體、去掉重複
      const alts = [...new Set([s2t[c.ch] || c.ch, ...(c.alts || []).map(a => s2t[a] || a)])].filter(a => a !== ch);
      return { ch, x0, x1, score: known ? 1 : c.score, hash: g && g.hash, rows: g && g.rows, alts };
    });
    out.push({ x: L.x, y: L.y, w: L.w, h: L.h, chars });
  }
  return out;
}

// 字的筆畫遮罩：跟背景顏色差很多的點
function inkMask(f, L) {
  const x0 = Math.max(0, Math.floor(L.x)), y0 = Math.max(0, Math.floor(L.y));
  const x1 = Math.min(f.w, Math.ceil(L.x + L.w)), y1 = Math.min(f.h, Math.ceil(L.y + L.h));
  const W = x1 - x0, H = y1 - y0, count = new Map();
  const px = (x, y) => { const i = (y * f.w + x) * 4; return [f.data[i], f.data[i + 1], f.data[i + 2]]; };
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const [r, g, b] = px(x, y), k = (r >> 5) << 6 | (g >> 5) << 3 | (b >> 5);
    count.set(k, (count.get(k) || 0) + 1);
  }
  let bgK = 0, best = -1;
  for (const [k, n] of count) if (n > best) { best = n; bgK = k; }
  const bg = [(bgK >> 6 & 7) * 32 + 16, (bgK >> 3 & 7) * 32 + 16, (bgK & 7) * 32 + 16];
  const far = ([r, g, b]) => Math.abs(r - bg[0]) + Math.abs(g - bg[1]) + Math.abs(b - bg[2]) > 150;
  // 字底下有圖時（跟背景差很多的顏色不只一種），只算「最像字的那一種顏色」，不把圖的筆觸當成字
  let inkK = -1, inkD = -1;
  if (count.size >= 3) for (const [k, n] of count) {
    if (k === bgK || n < W * H * 0.03) continue;
    const c = [(k >> 6 & 7) * 32 + 16, (k >> 3 & 7) * 32 + 16, (k & 7) * 32 + 16];
    const d = Math.abs(c[0] - bg[0]) + Math.abs(c[1] - bg[1]) + Math.abs(c[2] - bg[2]);
    if (d > inkD) { inkD = d; inkK = k; }
  }
  const isInk = inkK >= 0 && inkD > 150
    ? ([r, g, b]) => ((r >> 5) << 6 | (g >> 5) << 3 | (b >> 5)) === inkK
    : far;
  const m = new Uint8Array(W * H), col = new Uint16Array(W);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (isInk(px(x0 + x, y0 + y))) { m[y * W + x] = 1; col[x]++; }
  }
  return { x0, y0, W, H, m, col };
}
function snap(ink, x, r) {
  let best = x, bd = Infinity;
  for (let d = -Math.round(r); d <= Math.round(r); d++) {
    const xi = Math.round(x + d) - ink.x0;
    if (xi >= 0 && xi < ink.W && ink.col[xi] === 0 && Math.abs(d) < bd) { bd = Math.abs(d); best = x + d; }
  }
  return best;
}
function glyph(ink, gx0, gx1) {
  const a = Math.max(0, Math.round(gx0) - ink.x0), b = Math.min(ink.W, Math.round(gx1) - ink.x0);
  let minX = 1e9, maxX = -1, minY = 1e9, maxY = -1;
  for (let y = 0; y < ink.H; y++) for (let x = a; x < b; x++) if (ink.m[y * ink.W + x]) {
    if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  if (maxX < 0) return null;
  const rows = [];
  for (let y = minY; y <= maxY; y++) {
    let r = '';
    for (let x = minX; x <= maxX; x++) r += ink.m[y * ink.W + x] ? '1' : '0';
    rows.push(r);
  }
  let h = 0x811c9dc5;
  const s = rows.join('/');
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return { hash: (h >>> 0).toString(16).padStart(8, '0') + '-' + (maxX - minX + 1) + 'x' + rows.length, rows };
}
function remember(g, ch, score, L) {
  if (log.some(e => e.hash === g.hash)) return;
  log.push({ hash: g.hash, guess: ch, score: +score.toFixed(2), line: L.text, rows: g.rows, t: Date.now() });
  if (log.length > 3000) log = log.slice(-3000);
  saveLog();
}

// ---------- 右邊面板：整段加注音 ----------
function lineText(L) { return L.chars.map(c => c.ch).join(''); }

// 遊戲對話框會自動折行：同一段被拆成好幾行。把它們接回一段，遇到句尾標點才換段。
const ENDS = /[。！？!?」』…：:]$/;
function paragraphs(lines) {
  const paras = [];
  lines.forEach((L, li) => {
    const p = paras[paras.length - 1], prev = p && lines[p[p.length - 1]];
    const join = prev && !ENDS.test(lineText(prev))
      && L.y > prev.y && L.y - (prev.y + prev.h) < prev.h          // 緊接在下一行
      && Math.abs(L.x - prev.x) < prev.h                           // 左邊對齊
      && L.h < prev.h * 1.3 && prev.h < L.h * 1.3;                 // 字一樣大
    if (join) p.push(li); else paras.push([li]);
  });
  return paras;
}

function render() {
  const box = $('lines');
  box.textContent = '';
  if (!current || !current.lines.length) {
    box.innerHTML = '<p class="empty">這個畫面沒有找到字。</p>';
    return;
  }
  current.paras = paragraphs(current.lines);
  current.paras.forEach(lis => {
    const refs = lis.flatMap(li => current.lines[li].chars.map((_, ci) => [li, ci]));
    const pairs = Reading.annotate(refs.map(([li, ci]) => current.lines[li].chars[ci].ch).join(''));
    let k = 0;
    lis.forEach(li => { const L = current.lines[li]; L.pairs = pairs.slice(k, k += L.chars.length); });
    const div = document.createElement('div');
    div.className = 'line';
    Zhuyin.render(div, pairs);
    [...div.children].forEach((el, i) => {
      if (!refs[i]) return;
      const [li, ci] = refs[i];
      if (current.lines[li].chars[ci].score < 0.6) el.classList.add('unsure');
      el.addEventListener('click', ev => {
        const r = el.getBoundingClientRect();
        showCard(li, ci, r.left, r.bottom + 6);
        ev.stopPropagation();
      });
    });
    box.appendChild(div);
  });
}


// ---------- 滑鼠指到遊戲畫面上的字 ----------
// 遊戲畫面在框裡的實際位置（模擬器會依遊戲比例留黑邊）
function gameRect() {
  const st = $('stage').getBoundingClientRect();
  let aspect = 4 / 3;
  try { aspect = EJS_emulator.gameManager.getVideoDimensions('aspect') || aspect; } catch {}
  let w = st.width, h = st.height;
  if (w / h > aspect) w = h * aspect; else h = w / aspect;
  const ox = (st.width - w) / 2, oy = (st.height - h) / 2;
  return { left: st.left + ox, top: st.top + oy, width: w, height: h, ox, oy };
}
let hoverTimer = null, hoverKey = '';
$('stage').addEventListener('mousemove', ev => {
  if (!current) return;
  const r = gameRect();
  const nx = (ev.clientX - r.left) / r.width * current.w, ny = (ev.clientY - r.top) / r.height * current.h;
  let hit = null;
  current.lines.forEach((L, li) => {
    if (ny < L.y || ny > L.y + L.h || nx < L.x - 4 || nx > L.x + L.w + 4) return;
    L.chars.forEach((c, ci) => { if (nx >= c.x0 && nx < c.x1) hit = [li, ci]; });
  });
  const key = hit ? hit.join(',') : '';
  if (key === hoverKey) return;
  hoverKey = key;
  clearTimeout(hoverTimer);
  $('overlay').textContent = '';
  if (!hit) { if (!cardPinned) hideCard(); return; }
  const [li, ci] = hit, L = current.lines[li], c = L.chars[ci];
  const hl = document.createElement('div');
  hl.className = 'hl';
  const sx = r.width / current.w, sy = r.height / current.h, ox = r.ox, oy = r.oy;
  Object.assign(hl.style, { left: ox + c.x0 * sx - 3 + 'px', top: oy + L.y * sy - 3 + 'px', width: (c.x1 - c.x0) * sx + 6 + 'px', height: L.h * sy + 6 + 'px' });
  $('overlay').appendChild(hl);
  hoverTimer = setTimeout(() => showCard(li, ci, ev.clientX + 18, ev.clientY + 18), 150);
});
$('stage').addEventListener('mouseleave', () => { clearTimeout(hoverTimer); hoverKey = ''; $('overlay').textContent = ''; if (!cardPinned) hideCard(); });

// ---------- 小卡 ----------
let cardPinned = false, cardCtx = null;
const card = $('card');
card.addEventListener('mouseenter', () => { cardPinned = true; });
card.addEventListener('mouseleave', () => { cardPinned = false; });
document.addEventListener('click', ev => { if (!card.contains(ev.target)) { cardPinned = false; hideCard(); } });
function hideCard() { card.hidden = true; $('fixForm').hidden = true; }

async function showCard(li, ci, px, py) {
  const L = current.lines[li], c = L.chars[ci], pair = L.pairs[ci];
  cardCtx = { li, ci };
  Zhuyin.render($('cardChar'), [pair]);
  $('cardWord').textContent = '';
  $('cardDef').textContent = isHan(c.ch) ? '查字典中…' : '';
  $('cardSrc').textContent = '';
  $('fixForm').hidden = true;
  card.hidden = false;
  const place = () => {
    const w = card.offsetWidth, h = card.offsetHeight;
    card.style.left = Math.max(8, Math.min(px, innerWidth - w - 8)) + 'px';
    card.style.top = Math.max(8, Math.min(py, innerHeight - h - 8)) + 'px';
  };
  place();
  if (!isHan(c.ch)) return;

  const found = await findWord(li, ci);
  if (!cardCtx || cardCtx.li !== li || cardCtx.ci !== ci) return;  // 滑鼠已經移走
  if (!found) { $('cardDef').textContent = '字典裡查不到（或是沒有網路）。'; place(); return; }
  const { word, offset, het } = found;
  const zys = cleanBpmf(het.bopomofo);
  const wordPairs = [...word].map((ch, i) => [ch, zys[i] || '']);
  if (zys[offset]) Zhuyin.render($('cardChar'), [[c.ch, zys[offset]]]);
  if ([...word].length > 1) Zhuyin.render($('cardWord'), wordPairs);
  const ol = document.createElement('ol');
  (het.definitions || []).slice(0, 3).forEach(d => {
    const li2 = document.createElement('li');
    li2.textContent = d.def.replace(/[`~]/g, '');
    ol.appendChild(li2);
  });
  $('cardDef').textContent = '';
  $('cardDef').appendChild(ol);
  $('cardSrc').textContent = '解釋：教育部《重編國語辭典修訂本》（萌典 moedict.tw）';
  place();
}


// ---------- 修正錯字 ----------
// Chromebook 不一定有注音輸入法：先給候選字用點的，都不對就「先回報」，最後才是自己打字。
function clampCard() {
  const r = card.getBoundingClientRect();
  if (r.bottom > innerHeight - 8) card.style.top = Math.max(8, innerHeight - r.height - 8) + 'px';
}
$('cardFix').onclick = () => {
  if (!cardCtx) return;
  const c = current.lines[cardCtx.li].chars[cardCtx.ci];
  const box = $('fixAlts');
  box.textContent = '';
  (c.alts || []).slice(0, 6).forEach(a => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'altBtn';
    Zhuyin.render(b, Reading.annotate(a));
    b.onclick = () => applyFix(a);
    box.appendChild(b);
  });
  $('fixAltsHint').textContent = box.children.length ? '是哪一個字？點一下：' : '電腦猜不出別的字。';
  $('fixInput').value = '';
  $('fixMsg').textContent = '';
  $('fixForm').hidden = false;
  clampCard();
};

function applyFix(v) {
  if (!v || !cardCtx) return;
  const L = current.lines[cardCtx.li], c = L.chars[cardCtx.ci];
  if (c.hash) {
    memory[c.hash] = v;
    store.set('sea2.glyphs', memory);
    const e = log.find(x => x.hash === c.hash);
    if (e) { e.fixed = v; delete e.wrong; }
    else log.push({ hash: c.hash, guess: c.ch, fixed: v, line: lineText(L), rows: c.rows, t: Date.now() });
    saveLog();
  }
  c.alts = [c.ch, ...(c.alts || [])].filter(a => a !== v);
  c.ch = v; c.score = 1;
  render();
  showCard(cardCtx.li, cardCtx.ci, parseFloat(card.style.left), parseFloat(card.style.top));
}

// 不知道正確的字：只記下「這個字錯了」，連同整句和字形，匯出後讓 Claude 從上下文推
$('fixReport').onclick = () => {
  if (!cardCtx) return;
  const L = current.lines[cardCtx.li], c = L.chars[cardCtx.ci];
  if (c.hash) {
    const e = log.find(x => x.hash === c.hash);
    const entry = { hash: c.hash, guess: c.ch, wrong: true, alts: c.alts, line: lineText(L), rows: c.rows, t: Date.now() };
    if (e) Object.assign(e, entry); else log.push(entry);
    saveLog();
  }
  c.score = Math.min(c.score, 0.5);  // 右邊面板用紅色虛線標出來
  render();
  $('fixMsg').textContent = '✅ 記下來了，謝謝！之後會修好。';
};

$('fixTyped').onsubmit = ev => {
  ev.preventDefault();
  applyFix([...$('fixInput').value.trim()][0]);
};

// ---------- 萌典查詞（有快取） ----------
let dictCache = {};   // IndexedDB 'sea2.dict'，開始時載入；最多留 DICT_MAX 個詞，太多就丟最舊的
const DICT_MAX = 5000;
async function lookup(word) {
  if (word in dictCache) return dictCache[word];
  let v = null;
  try {
    const r = await fetch('https://www.moedict.tw/uni/' + encodeURIComponent(word));
    if (r.ok) {
      const j = await r.json();
      v = (j.heteronyms || []).map(h => ({ bopomofo: h.bopomofo || '', definitions: (h.definitions || []).map(d => ({ def: d.def || '' })) }));
      if (!v.length) v = null;
    }
  } catch { return null; }  // 沒網路：不要記成「查不到」
  dictCache[word] = v;
  const ks = Object.keys(dictCache);
  if (ks.length > DICT_MAX) for (const k of ks.slice(0, ks.length - DICT_MAX)) delete dictCache[k];
  saveLater('sea2.dict', () => dictCache);
  return v;
}
function cleanBpmf(b) {
  return (b || '').replace(/（[^）]*）/g, '').replace(/\s+/g, ' ').trim().split(' ');
}
// 找包含這個字、字典裡有的最長的詞（最多 4 個字）
async function findWord(li0, ci0) {
  // 用整段來找詞，跨行的詞（像「古代／巨石」）也查得到
  const lis = (current.paras || [[li0]]).find(p => p.includes(li0)) || [li0];
  const refs = lis.flatMap(li => current.lines[li].chars.map((c, ci) => ({ li, ci, ch: c.ch, zy: current.lines[li].pairs[ci][1] })));
  const ci = refs.findIndex(r => r.li === li0 && r.ci === ci0);
  const chars = refs.map(r => r.ch);
  const cand = [];
  for (let len = 4; len >= 1; len--) for (let st = ci - len + 1; st <= ci; st++) {
    if (st < 0 || st + len > chars.length) continue;
    const seg = chars.slice(st, st + len);
    if (seg.every(isHan)) cand.push({ word: seg.join(''), offset: ci - st });
  }
  const res = await Promise.all(cand.map(x => lookup(x.word)));
  for (let i = 0; i < cand.length; i++) {
    if (!res[i]) continue;
    const mine = refs.slice(ci - cand[i].offset, ci - cand[i].offset + [...cand[i].word].length).map(r => r.zy).join(' ');
    const het = res[i].find(h => cleanBpmf(h.bopomofo).join(' ') === mine) || res[i][0];
    return { ...cand[i], het };
  }
  return null;
}

// ---------- 選單 ----------
$('menuBtn').onclick = ev => { $('menu').hidden = !$('menu').hidden; ev.stopPropagation(); };
document.addEventListener('click', ev => { if (!$('menu').contains(ev.target)) $('menu').hidden = true; });
$('exportBtn').onclick = () => {
  const data = { app: 'sea2', exportedAt: new Date().toISOString(), controls: store.get('sea2.controls', null), fixes: memory, glyphs: log };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  a.download = `sea2-辨識資料-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  $('menu').hidden = true;
};
$('clearMem').onclick = () => {
  memory = {}; store.set('sea2.glyphs', memory);
  $('menu').hidden = true;
  status('已清除這台電腦的修正');
};

// ---------- 開始 ----------
// 把模型、模擬器存在這台電腦（sw.js）：第二次開起就不用再下載，沒網路也能玩
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(err => console.warn('Service Worker 註冊失敗', err));

(async () => {
  const [a, b] = await Promise.all([
    fetch('data/s2t.json').then(r => r.json()),
    fetch('data/glyphs.json').then(r => r.ok ? r.json() : {}).catch(() => ({})),
    Reading.init(''),
  ]);
  s2t = a; sharedGlyphs = b;
  worker.postMessage({ id: 0, warmup: true });  // 先載入辨識模型
  [log, dictCache] = await Promise.all([loadBig('sea2.log', []), loadBig('sea2.dict', {})]);
  // 請瀏覽器不要在空間不夠時自動清掉 ROM、存檔、辨識模型
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  try {
    const saved = await idb.get('rom');
    if (saved && saved.blob) startEmu(saved.blob, saved.name, true);
  } catch (err) { console.warn(err); }
})();
})();
