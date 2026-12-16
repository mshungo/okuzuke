// 写真から文字とバーコードを読む。すべてこの端末の中で行い、写真はどこにも送らない。
import { toLines, plain, cjkRatio } from './lines.js';
import { parseBook, parseCover, isbnOk, to13 } from './parse.js';

const at = (p) => new URL('../' + p, import.meta.url).href;

/* ---------- 写真 ---------- */
export async function shrink(blob, max, quality = 0.88) {
  return toJpeg(await draw(blob, max), quality);
}
// 時計回りに 90・180・270 度回した写真を返す
export async function turn(blob, deg) {
  return toJpeg(turned(await draw(blob, 4000), deg), 0.9);
}
function turned(src, deg) {
  if (!deg) return src;
  const side = deg % 180 !== 0, c = document.createElement('canvas');
  c.width = side ? src.height : src.width; c.height = side ? src.width : src.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.translate(c.width / 2, c.height / 2);
  g.rotate((deg * Math.PI) / 180);
  g.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}
function toJpeg(c, quality) {
  return new Promise((ok, ng) => c.toBlob((b) => (b ? ok(b) : ng(new Error('写真を開けませんでした'))), 'image/jpeg', quality));
}
async function draw(blob, max) {
  let im;
  try { im = await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch {
    // 大きすぎる写真などで失敗したら、画像として開き直す
    const url = URL.createObjectURL(blob);
    im = new Image();
    im.src = url;
    try { await im.decode(); } catch { throw new Error('写真を開けませんでした。形式がJPEGかPNGか確かめてください'); } finally { URL.revokeObjectURL(url); }
  }
  const k = Math.min(1, max / Math.max(im.width, im.height));
  const c = document.createElement('canvas');
  c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(im, 0, 0, c.width, c.height);
  im.close?.();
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

// 机の本を真上から撮ると、スマホは写真の上下左右を取り違えやすい。
// 字の並ぶ向きから候補をしぼって読み、確かさが高いものを正しい向きとする（正しければ 65 以上、違えば 45 以下になる）
let lastTurn = 90; // 同じ撮り方が続くので、前に当たった向きから試す
const GOOD = 58;
function candidates(skew, landscape) {
  const side = [lastTurn, 360 - lastTurn];
  const yoko = (d) => ({ deg: d, lang: 'jpn' }), tate = (d) => ({ deg: d, lang: 'jpn_vert' });
  const along = landscape ? [yoko(0), ...side.map(tate), yoko(180)] : [yoko(0), yoko(180), ...side.map(tate)];
  const down = landscape ? [...side.map(yoko), tate(0), tate(180)] : [tate(0), ...side.map(yoko), tate(180)];
  if (skew.sure < 0.25) return skew.vertical ? [...down, ...along] : [...along, ...down];
  return skew.vertical ? down : along;
}

// mode: auto / yoko / tate / western。返り値の deg は、写真を起こすのに時計回りに回した角度
async function readPage(blob, mode, cover = false) {
  const { canvas, skew } = await prepare(await draw(blob, 2200), cover);
  let list = candidates(skew, canvas.width > canvas.height * 1.1);
  if (mode === 'tate') list = list.filter((c) => c.lang === 'jpn_vert');
  if (mode === 'yoko' || mode === 'western') list = list.filter((c) => c.lang === 'jpn');
  if (!list.length) list = [0, lastTurn, 360 - lastTurn, 180].map((deg) => ({ deg, lang: mode === 'tate' ? 'jpn_vert' : 'jpn' }));
  let best = null;
  for (const { deg, lang } of list) {
    const c = turned(canvas, deg), psm = lang === 'jpn_vert' ? 5 : cover ? 11 : 4;
    let r = await ocr(c, mode === 'western' ? 'fra' : lang, mode === 'western' && cover ? 3 : psm);
    const n = r.lines.reduce((s, l) => s + l.text.length, 0);
    const score = r.conf * Math.min(1, n / (cover ? 8 : 20));
    if (!best || score > best.score) best = { ...r, deg, score, c };
    if (score >= GOOD) break;
  }
  if (best.deg && best.score < 50) best = { ...best, deg: 0 }; // どの向きでも読めないなら、写真は回さない
  if (best.deg % 180) lastTurn = best.deg;
  if (mode === 'auto' && !best.vertical && cjkRatio(plain(best.lines)) < 0.35) {
    const w = await ocr(best.c, 'fra', cover ? 3 : 4);
    if (w.conf > best.conf - 8) best = { ...best, ...w };
  }
  const { c, ...r } = best;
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
// 起こした写真（cover と pages）も一緒に返す
export async function readBook({ cover, pages = [] }, mode = 'auto', say = () => {}) {
  let code = '';
  say('バーコードを探しています');
  for (const b of [...pages, cover]) if (b && !code) code = await barcode(b);
  let lines = [], vertical = false;
  const upright = [];
  for (const [i, p] of pages.entries()) {
    say(pages.length > 1 ? `奥付を読んでいます（${i + 1}／${pages.length}枚目）` : '奥付を読んでいます');
    const r = await readPage(p, mode);
    if (!i) vertical = r.vertical;
    lines.push(...r.lines);
    upright.push(r.deg ? await turn(p, r.deg) : p);
  }
  let front = null;
  if (cover) {
    say('書影を読んでいます');
    front = await readPage(cover, pages.length ? 'auto' : mode, true);
    if (front.deg) cover = await turn(cover, front.deg);
  }
  const r = pages.length ? parseBook(lines, front?.lines, vertical) : parseCover(front.lines, front.vertical);
  if (code && (!r.fields.ISBN || to13(r.fields.ISBN) !== code)) { r.fields.ISBN = code; delete r.doubts.ISBN; }
  const text = [lines.length && plain(lines), front?.lines.length && '［書影］\n' + plain(front.lines)].filter(Boolean).join('\n\n');
  return { ...r, cover, pages: upright, text };
}
