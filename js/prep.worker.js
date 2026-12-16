import { toGray, toRGBA, flatten, dropLines, findSkew, rotate } from './image.js';
onmessage = ({ data: { id, rgba, width, height, cover } }) => {
  try {
    const clean = dropLines(flatten(toGray(new Uint8ClampedArray(rgba), width, height), cover), cover);
    const skew = findSkew(clean, clean.glyphs);
    const out = toRGBA(rotate(clean, skew.angle));
    postMessage({ id, rgba: out.buffer, width, height, skew: { ...skew, count: clean.glyphs.length } }, [out.buffer]);
  } catch (e) { postMessage({ id, error: String(e) }); }
};
