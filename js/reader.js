// 写真から文字とバーコードを読む。すべてこの端末の中で行い、写真はどこにも送らない。
import { toLines, plain, cjkRatio } from './lines.js';
import { parseBook, isbnOk, to13 } from './parse.js';

const at = (p) => new URL('../' + p, import.meta.url).href;

/* ---------- 写真 ---------- */
export async function shrink(blob, max, quality = 0.88) {
  const c = await draw(blob, max);
  return new Promise((ok, ng) => c.toBlob((b) => (b ? ok(b) : ng(new Error('写真を開けませんでした'))), 'image/jpeg', quality));
}
async function draw(blob, max) {
  let im;
  try { im = await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { throw new Error('写真を開けませんでした'); }
  const k = Math.min(1, max / Math.max(im.width, im.height));
  const c = document.createElement('canvas');
  c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(im, 0, 0, c.width, c.height);
  im.close();
  return c;
}

let prep, jobs = new Map(), seq = 0;
function prepare(canvas, cover) {
  if (!prep) {
    prep = new Worker(at('js/prep.worker.js'), { type: 'module' });
    prep.onmessage = ({ data }) => { const j = jobs.get(data.id); jobs.delete(data.id); data.error ? j.ng(new Error(data.error)) : j.ok(data); };
  }
  const { width, height } = canvas, d = canvas.getContext('2d').getImageData(0, 0, width, height);
  return new Promise((ok, ng) => { const id = ++seq; jobs.set(id, { ok, ng }); prep.postMessage({ id, rgba: d.data.buffer, width, height, cover }, [d.data.buffer]); })
    .then((r) => { canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(r.rgba), r.width, r.height), 0, 0); return { canvas, skew: r.skew }; });
}

/* ---------- 文字 ---------- */
const workers = {};
function ocrWorker(lang) {
  return (workers[lang] ??= Tesseract.createWorker(lang, 1, { workerPath: at('vendor/tesseract/worker.min.js'), corePath: at('vendor/tesseract'), langPath: at('vendor/tessdata'), cacheMethod: 'none', workerBlobURL: false })
    .catch((e) => { delete workers[lang]; throw new Error('文字認識の部品を読み込めませんでした'); }));
}
async function ocr(canvas, lang, psm) {
  const w = await ocrWorker(lang);
  await w.setParameters({ tessedit_pageseg_mode: String(psm), preserve_interword_spaces: '1', user_defined_dpi: '300' });
  const { data } = await w.recognize(canvas, {}, { blocks: true, text: false });
  const lines = toLines(data.blocks, lang === 'jpn_vert');
  const n = lines.reduce((s, l) => s + l.text.length, 0);
  return { lines, vertical: lang === 'jpn_vert', conf: n ? lines.reduce((s, l) => s + l.conf * l.text.length, 0) / n : 0 };
}

// mode: auto / yoko / tate / western
async function readPage(blob, mode, cover = false) {
  const { canvas, skew } = await prepare(await draw(blob, 2200), cover);
  const psm = cover ? 11 : 4;
  if (mode === 'western') return ocr(canvas, 'fra', cover ? 3 : 4);
  if (mode === 'tate') return ocr(canvas, 'jpn_vert', 5);
  if (mode === 'yoko') return ocr(canvas, 'jpn', psm);
  const first = skew.vertical ? ['jpn_vert', 5] : ['jpn', psm], other = skew.vertical ? ['jpn', psm] : ['jpn_vert', 5];
  let r = await ocr(canvas, ...first);
  if (cjkRatio(plain(r.lines)) < 0.35 && !skew.vertical) {
    const w = await ocr(canvas, 'fra', cover ? 3 : 4);
    if (w.conf > r.conf - 8) return w;
  }
  if (r.conf < 60 || skew.sure < 0.25) { const s = await ocr(canvas, ...other); if (s.conf > r.conf) r = s; }
  return r;
}

/* ---------- バーコード ---------- */
let zx;
async function barcode(blob) {
  try {
    zx ??= ZXingWASM.prepareZXingModule({ overrides: { locateFile: (p) => at('vendor/zxing/' + p) }, fireImmediately: true });
    await zx;
    const hits = await ZXingWASM.readBarcodes(blob, { formats: ['EAN-13'], tryHarder: true, maxNumberOfSymbols: 4 });
    return hits.map((h) => h.text).find((t) => /^97[89]/.test(t) && isbnOk(t)) || '';
  } catch { return ''; }
}

/* ---------- 一冊 ---------- */
export async function readBook({ cover, pages }, mode = 'auto', say = () => {}) {
  let code = '';
  say('バーコードを探しています');
  for (const b of [...pages, cover]) if (b && !code) code = await barcode(b);
  let lines = [], vertical = false;
  for (const [i, p] of pages.entries()) {
    say(pages.length > 1 ? `奥付を読んでいます（${i + 1}／${pages.length}枚目）` : '奥付を読んでいます');
    const r = await readPage(p, mode);
    if (!i) vertical = r.vertical;
    lines.push(...r.lines);
  }
  let coverLines = [], r = parseBook(lines, [], vertical);
  // 表紙の文字は、奥付で書名か著者が足りないときだけ読む
  if (cover && (r.doubts.title || r.doubts.creators)) {
    say('表紙を読んでいます');
    coverLines = (await readPage(cover, r.ja || mode !== 'auto' ? mode : 'western', true)).lines;
    r = parseBook(lines, coverLines, vertical);
  }
  if (code && (!r.fields.ISBN || to13(r.fields.ISBN) !== code)) { r.fields.ISBN = code; delete r.doubts.ISBN; }
  return { ...r, text: plain(lines) + (coverLines.length ? '\n\n［表紙］\n' + plain(coverLines) : '') };
}
