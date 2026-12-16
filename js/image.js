// 画像の下ごしらえ。画素の配列だけを扱うので、ブラウザでも Node でも動く。
// gray = { data: Uint8Array, width, height }

export function toGray(rgba, width, height) {
  const data = new Uint8Array(width * height);
  for (let i = 0, j = 0; i < data.length; i++, j += 4) {
    data[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  }
  return { data, width, height };
}

export function toRGBA(gray) {
  const out = new Uint8ClampedArray(gray.width * gray.height * 4);
  for (let i = 0, j = 0; i < gray.data.length; i++, j += 4) {
    out[j] = out[j + 1] = out[j + 2] = gray.data[i];
    out[j + 3] = 255;
  }
  return out;
}

// 紙の明るさを升目ごとに見積もって割り、影を消す。紙の外（机など）は白く塗る。
export function flatten(gray, cover = false) {
  const { width, height } = gray;
  let { data } = gray;
  if (cover) { // 濃い色の表紙に白い字のときは、白黒を入れ替える
    const h = new Uint32Array(256);
    for (let i = 0; i < data.length; i += 7) h[data[i]]++;
    let n = 0, mid = 0;
    while (n < data.length / 14) n += h[mid++];
    if (mid < 115) data = data.map((v) => 255 - v);
  }
  const B = Math.max(12, Math.round(Math.max(width, height) / 70));
  const bw = Math.ceil(width / B), bh = Math.ceil(height / B);
  let bg = new Float32Array(bw * bh);
  const hist = new Uint32Array(256);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    hist.fill(0);
    let n = 0;
    const y1 = Math.min(height, (by + 1) * B), x1 = Math.min(width, (bx + 1) * B);
    for (let y = by * B; y < y1; y += 2) for (let x = bx * B; x < x1; x += 2) { hist[data[y * width + x]]++; n++; }
    let k = 0, v = 255;
    while (v > 0 && (k += hist[v]) < n * 0.15) v--;
    bg[by * bw + bx] = v;
  }
  const bright = Float32Array.from(bg).sort()[Math.floor(bg.length * 0.9)];
  const dark = bg.map((v) => (v < bright * 0.5 ? 1 : 0));
  // 紙の外は画面の端から続いている暗い部分だけ。黒い帯や写真は残す。境目の影ごと消すため少し太らせる。
  const reach = new Uint8Array(dark.length), stack = [];
  const push = (x, y) => { const i = y * bw + x; if (x >= 0 && y >= 0 && x < bw && y < bh && dark[i] && !reach[i]) { reach[i] = 1; stack.push(i); } };
  if (!cover) for (let x = 0; x < bw; x++) { push(x, 0); push(x, bh - 1); }
  if (!cover) for (let y = 0; y < bh; y++) { push(0, y); push(bw - 1, y); }
  while (stack.length) { const i = stack.pop(), x = i % bw, y = (i - x) / bw; push(x + 1, y); push(x - 1, y); push(x, y + 1); push(x, y - 1); }
  const outside = new Uint8Array(dark.length);
  const FAT = 2;
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (reach[y * bw + x]) {
    for (let dy = -FAT; dy <= FAT; dy++) for (let dx = -FAT; dx <= FAT; dx++) {
      const yy = y + dy, xx = x + dx;
      if (yy >= 0 && xx >= 0 && yy < bh && xx < bw) outside[yy * bw + xx] = 1;
    }
  }
  // 紙の内側だけで平均して、升目の境を目立たなくする
  const smooth = new Float32Array(bg.length);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    let s = 0, n = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const yy = y + dy, xx = x + dx;
      if (yy < 0 || xx < 0 || yy >= bh || xx >= bw || outside[yy * bw + xx]) continue;
      s += bg[yy * bw + xx]; n++;
    }
    smooth[y * bw + x] = n ? s / n : bright;
  }
  const out = new Uint8Array(data.length);
  for (let y = 0; y < height; y++) {
    const fy = Math.min(bh - 1, Math.max(0, y / B - 0.5)), y0 = Math.floor(fy), y1 = Math.min(bh - 1, y0 + 1), ty = fy - y0;
    const by = Math.floor(y / B);
    for (let x = 0; x < width; x++) {
      if (outside[by * bw + Math.floor(x / B)]) { out[y * width + x] = 255; continue; }
      const fx = Math.min(bw - 1, Math.max(0, x / B - 0.5)), x0 = Math.floor(fx), x1 = Math.min(bw - 1, x0 + 1), tx = fx - x0;
      const b = (smooth[y0 * bw + x0] * (1 - tx) + smooth[y0 * bw + x1] * tx) * (1 - ty)
        + (smooth[y1 * bw + x0] * (1 - tx) + smooth[y1 * bw + x1] * tx) * ty;
      const r = (data[y * width + x] / b - 0.15) / 0.75;
      out[y * width + x] = r <= 0 ? 0 : r >= 1 ? 255 : Math.round(r * 255);
    }
  }
  return { data: out, width, height };
}

// 文字どうしが横に並んでいるか縦に並んでいるかを、いちばん近い隣の文字の向きで決める。
function readsVertically(glyphs) {
  if (glyphs.length < 12) return { vertical: false, sure: 0 };
  const sizes = glyphs.map((g) => Math.max(g.w, g.h)).sort((a, b) => a - b);
  const em = sizes[Math.floor(sizes.length * 0.88)]; // 部品に割れた字に引きずられないよう大きめの値をとる
  const big = glyphs.filter((g) => Math.max(g.w, g.h) > em * 0.4 && Math.max(g.w, g.h) < em * 3).slice(0, 2500);
  let hor = 0, ver = 0;
  for (const g of big) {
    let best = Infinity, dir = 0;
    for (const k of big) {
      const dx = Math.abs(k.x - g.x), dy = Math.abs(k.y - g.y), d = Math.hypot(dx, dy);
      if (d < em * 0.7 || d >= best) continue; // 近すぎるものは同じ字の部品
      best = d; dir = dx > dy * 2 ? 1 : dy > dx * 2 ? -1 : 0;
    }
    if (best > em * 3) continue;
    if (dir > 0) hor++; else if (dir < 0) ver++;
  }
  return { vertical: ver > hor, sure: Math.abs(ver - hor) / Math.max(1, ver + hor) };
}

// 縦書きか横書きかと、行がいちばんくっきり並ぶ傾きを返す。
export function findSkew(gray, glyphs) {
  const { data, width, height } = gray;
  const { vertical, sure } = readsVertically(glyphs);
  const step = Math.max(1, Math.round(Math.max(width, height) / 900));
  const pts = [];
  for (let y = 0; y < height; y += step) for (let x = 0; x < width; x += step) {
    if (data[y * width + x] < 110) pts.push(x / step, y / step);
  }
  if (pts.length < 200) return { angle: 0, vertical, sure };
  const size = Math.ceil((width + height) / step) * 2;
  const prof = new Float64Array(size);
  const sharp = (deg) => {
    prof.fill(0);
    const a = (deg * Math.PI) / 180, s = Math.sin(a), c = Math.cos(a);
    for (let i = 0; i < pts.length; i += 2) {
      const p = vertical ? pts[i] * c + pts[i + 1] * s : pts[i + 1] * c - pts[i] * s;
      prof[Math.round(p + size / 4)]++;
    }
    let e = 0;
    for (let i = 1; i < size; i++) e += (prof[i] - prof[i - 1]) ** 2;
    return e;
  };
  let a = 0, e = -1;
  for (let d = -7; d <= 7; d += 0.5) { const v = sharp(d); if (v > e) { e = v; a = d; } }
  const a0 = a;
  for (let d = a0 - 0.4; d <= a0 + 0.4; d += 0.1) { const v = sharp(d); if (v > e) { e = v; a = d; } }
  return { angle: a, vertical, sure };
}

export function rotate(gray, deg) {
  if (Math.abs(deg) < 0.15) return gray;
  const { data, width, height } = gray;
  const a = (deg * Math.PI) / 180, s = Math.sin(a), c = Math.cos(a);
  const cx = width / 2, cy = height / 2;
  const out = new Uint8Array(data.length).fill(255);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const sx = (x - cx) * c - (y - cy) * s + cx, sy = (x - cx) * s + (y - cy) * c + cy;
    const x0 = Math.floor(sx), y0 = Math.floor(sy);
    if (x0 < 0 || y0 < 0 || x0 >= width - 1 || y0 >= height - 1) continue;
    const tx = sx - x0, ty = sy - y0, i = y0 * width + x0;
    out[y * width + x] = (data[i] * (1 - tx) + data[i + 1] * tx) * (1 - ty) + (data[i + width] * (1 - tx) + data[i + width + 1] * tx) * ty;
  }
  return { data: out, width, height };
}

// 長い罫線、枠、紙の縁の影など、文字ではありえない大きさのかたまりを白く塗る。
export function dropLines(gray, cover = false) {
  const { data, width, height } = gray;
  const N = data.length, seen = new Uint8Array(N), out = new Uint8Array(data);
  const limit = Math.max(width, height) * (cover ? 0.4 : 0.14), // 表紙は書名の字が大きいので、広めに残す
    edge = 4;
  const stack = new Int32Array(N);
  const glyphs = [];
  for (let i = 0; i < N; i++) {
    if (seen[i] || data[i] > 150) continue;
    let sp = 0, n = 0, x0 = width, x1 = 0, y0 = height, y1 = 0;
    const members = [];
    stack[sp++] = i; seen[i] = 1;
    while (sp) {
      const p = stack[--sp], x = p % width, y = (p - x) / width;
      members.push(p); n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && !seen[p - 1] && data[p - 1] <= 150) { seen[p - 1] = 1; stack[sp++] = p - 1; }
      if (x < width - 1 && !seen[p + 1] && data[p + 1] <= 150) { seen[p + 1] = 1; stack[sp++] = p + 1; }
      if (y > 0 && !seen[p - width] && data[p - width] <= 150) { seen[p - width] = 1; stack[sp++] = p - width; }
      if (y < height - 1 && !seen[p + width] && data[p + width] <= 150) { seen[p + width] = 1; stack[sp++] = p + width; }
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const atEdge = x0 < edge || y0 < edge || x1 > width - edge || y1 > height - edge;
    if (Math.max(w, h) > limit || (atEdge && n > 60)) {
      for (const p of members) {
        const x = p % width;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
          const q = p + dy * width + dx;
          if (q >= 0 && q < N && x + dx >= 0 && x + dx < width) out[q] = 255;
        }
      }
    } else if (Math.max(w, h) >= 8) glyphs.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, w, h });
  }
  return { data: out, width, height, glyphs };
}
