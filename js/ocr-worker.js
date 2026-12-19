// 文字辨識 Web Worker：PaddleOCR PP-OCRv5 mobile（繁簡日都認得）（偵測 + 辨識），用 onnxruntime-web 在瀏覽器裡跑。
// 收到 {id, width, height, data(RGBA)}，回傳 {id, lines:[{x,y,w,h,text,chars:[{ch,x,score,alts}]}], ms}
// 座標都是輸入影像（遊戲原生解析度）的座標。
importScripts('https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/ort.min.js');
ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
ort.env.wasm.numThreads = 1; // GitHub Pages 沒有 COOP/COEP 標頭，不能用多執行緒

const BASE = new URL('../models/', self.location.href).href;
let det, rec, keys, ready;

async function init() {
  const [d, r, k] = await Promise.all([
    ort.InferenceSession.create(BASE + 'ppocrv5_mobile_det.onnx'),
    ort.InferenceSession.create(BASE + 'ppocrv5_mobile_rec.onnx'),
    fetch(BASE + 'keys.txt').then(r => r.text()),
  ]);
  det = d; rec = r;
  keys = ['', ...k.split('\n'), ' ']; // 0 = CTC blank
}

// 雙線性縮放 RGBA → Float32 CHW，正規化到 [-1, 1]
function toTensor(src, sw, sh, sx, sy, cw, ch, dw, dh) {
  const out = new Float32Array(3 * dw * dh);
  const plane = dw * dh;
  for (let y = 0; y < dh; y++) {
    const fy = sy + (y + 0.5) * ch / dh - 0.5;
    const y0 = Math.max(0, Math.min(sh - 1, Math.floor(fy))), y1 = Math.min(sh - 1, y0 + 1), wy = Math.max(0, Math.min(1, fy - y0));
    for (let x = 0; x < dw; x++) {
      const fx = sx + (x + 0.5) * cw / dw - 0.5;
      const x0 = Math.max(0, Math.min(sw - 1, Math.floor(fx))), x1 = Math.min(sw - 1, x0 + 1), wx = Math.max(0, Math.min(1, fx - x0));
      for (let c = 0; c < 3; c++) {
        const a = src[(y0 * sw + x0) * 4 + c], b = src[(y0 * sw + x1) * 4 + c];
        const p = src[(y1 * sw + x0) * 4 + c], q = src[(y1 * sw + x1) * 4 + c];
        const v = (a * (1 - wx) + b * wx) * (1 - wy) + (p * (1 - wx) + q * wx) * wy;
        out[(2 - c) * plane + y * dw + x] = v / 127.5 - 1; // 模型吃 BGR
      }
    }
  }
  return out;
}

async function detect(img, W, H, scale) {
  const dw = Math.max(32, Math.round(W * scale / 32) * 32), dh = Math.max(32, Math.round(H * scale / 32) * 32);
  const t = new ort.Tensor('float32', toTensor(img, W, H, 0, 0, W, H, dw, dh), [1, 3, dh, dw]);
  const out = await det.run({ [det.inputNames[0]]: t });
  const prob = out[det.outputNames[0]].data;
  // 二值化 + 膨脹一格，再找連通區塊
  const bin = new Uint8Array(dw * dh);
  for (let i = 0; i < prob.length; i++) if (prob[i] > 0.3) bin[i] = 1;
  const dil = new Uint8Array(dw * dh);
  for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
    const i = y * dw + x;
    if (bin[i] || (x + 1 < dw && bin[i + 1]) || (y + 1 < dh && bin[i + dw]) || (x + 1 < dw && y + 1 < dh && bin[i + dw + 1])) dil[i] = 1;
  }
  const seen = new Uint8Array(dw * dh), boxes = [], stack = [];
  for (let s = 0; s < dil.length; s++) {
    if (!dil[s] || seen[s]) continue;
    let x0 = dw, y0 = dh, x1 = 0, y1 = 0, n = 0, sum = 0;
    stack.push(s); seen[s] = 1;
    while (stack.length) {
      const i = stack.pop(), x = i % dw, y = (i / dw) | 0;
      n++; sum += prob[i];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const j of [i - 1, i + 1, i - dw, i + dw]) {
        if (j < 0 || j >= dil.length || seen[j] || !dil[j]) continue;
        if ((j === i - 1 && x === 0) || (j === i + 1 && x === dw - 1)) continue;
        seen[j] = 1; stack.push(j);
      }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (Math.min(bw, bh) < 3 || sum / n < 0.5) continue;
    const d = bw * bh * 1.6 / (2 * (bw + bh)); // unclip
    const sx = W / dw, sy = H / dh;
    const bx = Math.max(0, (x0 - d) * sx), by = Math.max(0, (y0 - d) * sy);
    const ex = Math.min(W, (x1 + 1 + d) * sx), ey = Math.min(H, (y1 + 1 + d) * sy);
    boxes.push({ x: bx, y: by, w: ex - bx, h: ey - by });
  }
  boxes.sort((a, b) => (Math.abs(a.y - b.y) < 4 ? a.x - b.x : a.y - b.y));
  return boxes;
}

// 字底下有圖（例如角色介紹頁的帆船）：遊戲的字是單一純色、沒有陰影，
// 所以找出框裡「最像字的顏色」，其他顏色全部抹成背景色，只留最上層的字。
function textOnly(img, W, H, box) {
  const x0 = Math.max(0, Math.floor(box.x)), y0 = Math.max(0, Math.floor(box.y));
  const x1 = Math.min(W, Math.ceil(box.x + box.w)), y1 = Math.min(H, Math.ceil(box.y + box.h));
  const count = new Map();
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * W + x) * 4, k = img[i] << 16 | img[i + 1] << 8 | img[i + 2];
    count.set(k, (count.get(k) || 0) + 1);
  }
  if (count.size < 3) return null;                     // 只有字跟底色：本來就乾淨
  const total = (x1 - x0) * (y1 - y0);
  const rgb = k => [k >> 16 & 255, k >> 8 & 255, k & 255];
  const dist = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  let bgK = 0, bn = -1;
  for (const [k, n] of count) if (n > bn) { bn = n; bgK = k; }
  const bg = rgb(bgK);
  let inkK = -1, bd = -1;
  for (const [k, n] of count) if (k !== bgK && n >= total * 0.03 && dist(rgb(k), bg) > bd) { bd = dist(rgb(k), bg); inkK = k; }
  if (inkK < 0 || bd < 120) return null;
  const out = new Uint8ClampedArray(img);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * W + x) * 4;
    if ((img[i] << 16 | img[i + 1] << 8 | img[i + 2]) !== inkK) { out[i] = bg[0]; out[i + 1] = bg[1]; out[i + 2] = bg[2]; }
  }
  return out;
}

async function recognizeBest(img, W, H, box) {
  const a = await recognize(img, W, H, box);
  if (a.chars.length && a.chars.every(c => c.score >= 0.95)) return a;   // 很有把握就不用再認一次
  const clean = textOnly(img, W, H, box);
  if (!clean) return a;
  const b = await recognize(clean, W, H, box);
  const mean = r => r.chars.length ? r.chars.reduce((s, c) => s + c.score, 0) / r.chars.length : 0;
  return mean(b) > mean(a) ? b : a;
}

async function recognize(img, W, H, box) {
  const dh = 48, dw = Math.max(16, Math.min(1600, Math.ceil(dh * box.w / box.h)));
  const t = new ort.Tensor('float32', toTensor(img, W, H, box.x, box.y, box.w, box.h, dw, dh), [1, 3, dh, dw]);
  const out = await rec.run({ [rec.inputNames[0]]: t });
  const o = out[rec.outputNames[0]], [, T, C] = o.dims, p = o.data;
  const chars = [];
  let prev = 0, cur = null;
  for (let t2 = 0; t2 < T; t2++) {
    let best = 0, bv = -1;
    for (let c = 0; c < C; c++) { const v = p[t2 * C + c]; if (v > bv) { bv = v; best = c; } }
    if (best !== 0 && best === prev && cur) { cur.t1 = t2; cur.s = Math.max(cur.s, bv); }
    else if (best !== 0) { cur = { k: best, t0: t2, t1: t2, s: bv }; chars.push(cur); }
    else cur = null;
    prev = best;
  }
  // 每個字的候選字：這個字佔的幾格裡，每個字元出現過的最高分，取前幾名（修正錯字時讓人用點的）
  const altsOf = c => {
    const best = new Map();
    for (let t2 = c.t0; t2 <= c.t1; t2++) for (let k = 1; k < C; k++) {
      const v = p[t2 * C + k];
      if (v > 0.001 && k !== c.k && v > (best.get(k) || 0)) best.set(k, v);
    }
    return [...best].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k]) => keys[k]).filter(ch => ch && ch !== ' ');
  };
  const step = box.w / T;
  const list = chars.map(c => ({ ch: keys[c.k] ?? '', x: box.x + ((c.t0 + c.t1) / 2 + 0.5) * step, score: c.s, alts: altsOf(c) }))
                    .filter(c => c.ch !== ' ');
  return { ...box, text: list.map(c => c.ch).join(''), chars: list };
}

self.onmessage = async (e) => {
  const { id, width: W, height: H, data, scale = 2, warmup } = e.data;
  try {
    ready = ready || init();
    await ready;
    if (warmup) return self.postMessage({ id, ready: true });
    const t0 = performance.now();
    const img = new Uint8ClampedArray(data);
    const boxes = await detect(img, W, H, scale);
    const lines = [];
    for (const b of boxes) {
      const r = await recognizeBest(img, W, H, b);
      if (r.text) lines.push(r);
    }
    self.postMessage({ id, lines, ms: Math.round(performance.now() - t0) });
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message || err) });
  }
};
