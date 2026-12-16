import { toGray, toRGBA, flatten, dropLines, findSkew, rotate } from './image.js';
// 色味のばらつき。白い紙の奥付は小さく、絵や色のある表紙は大きい
function colour(d, width, height) {
  let n = 0, s = 0, q = 0;
  for (let y = Math.round(height * 0.15); y < height * 0.85; y += 6) for (let x = Math.round(width * 0.15); x < width * 0.85; x += 6) {
    const i = (y * width + x) * 4, v = d[i] - d[i + 2];
    n++; s += v; q += v * v;
  }
  return Math.sqrt(Math.max(0, q / n - (s / n) ** 2));
}
onmessage = ({ data: { id, rgba, width, height, cover, look } }) => {
  try {
    if (look) { // 読む前の下見。字の数、大きさ、色味だけを返す
      const d = new Uint8ClampedArray(rgba), g = dropLines(flatten(toGray(d, width, height))).glyphs;
      const sizes = g.map((x) => Math.max(x.w, x.h)).sort((a, b) => a - b);
      return postMessage({ id, count: g.length, em: (sizes[Math.floor(sizes.length * 0.88)] || 0) / Math.max(width, height), colour: colour(d, width, height) });
    }
    const clean = dropLines(flatten(toGray(new Uint8ClampedArray(rgba), width, height), cover), cover);
    const skew = findSkew(clean, clean.glyphs);
    const out = toRGBA(rotate(clean, skew.angle));
    postMessage({ id, rgba: out.buffer, width, height, skew: { ...skew, count: clean.glyphs.length } }, [out.buffer]);
  } catch (e) { postMessage({ id, error: String(e) }); }
};
