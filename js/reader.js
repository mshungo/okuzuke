// 写真から文字とバーコードを読む。すべてこの端末の中で行い、写真はどこにも送らない。
import { toLines, plain, cjkRatio } from './lines.js';
import { parseBook, parseCover, findIsbn, isbnOk, to13, languageOf } from './parse.js';
import { kindOf } from './sort.js';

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
function shrunk(src, k) {
  const c = document.createElement('canvas');
  c.width = Math.round(src.width * k); c.height = Math.round(src.height * k);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, c.width, c.height);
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
// 認識の部品は一つずつ使う。設定と読み取りの間に、ほかの写真が割り込まないようにする
let line = Promise.resolve();
const ocr = (...a) => { const r = line.then(() => ocrNow(...a)); line = r.catch(() => {}); return r; };
async function ocrNow(canvas, lang, psm) {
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
// 表紙は字が大きいので小さめの画像で読む。hint は、ほかの読み方で分かっている向き
const NOTHING = { lines: [], vertical: false, conf: 0, score: 0, deg: 0 };
async function readPage(blob, mode, cover = false, hint = null) {
  const { canvas, skew } = await prepare(await draw(blob, cover ? 1300 : 2200), cover);
  if (skew.count < 5) return NOTHING; // 絵や無地だけで、字らしいものがない
  const k = Math.min(1, 1300 / Math.max(canvas.width, canvas.height));
  let list = hint ? [hint] : candidates(skew, canvas.width > canvas.height * 1.1);
  if (mode === 'tate') list = list.filter((c) => c.lang === 'jpn_vert');
  if (mode === 'yoko' || mode === 'western') list = list.filter((c) => c.lang === 'jpn');
  if (!list.length) list = [0, lastTurn, 360 - lastTurn, 180].map((deg) => ({ deg, lang: mode === 'tate' ? 'jpn_vert' : 'jpn' }));
  let best = null, little = null;
  const attempt = async (src, { deg, lang }) => {
    const c = turned(src, deg), psm = lang === 'jpn_vert' ? 5 : cover ? 11 : 4;
    const r = await ocr(c, mode === 'western' ? 'fra' : lang, mode === 'western' && cover ? 3 : psm);
    const n = r.lines.reduce((s, l) => s + l.text.length, 0);
    return { ...r, deg, lang, c, score: r.conf * Math.min(1, n / (cover ? 8 : 20)) };
  };
  // いちばんありそうな向きは初めから細かく読む。外れたら縮めた画像で向きを探し、当たった向きだけ細かく読み直す
  for (const [i, to] of list.entries()) {
    if (i && k < 1) little ??= shrunk(canvas, k);
    const r = await attempt(i && little ? little : canvas, to);
    if (!best || r.score > best.score) best = { ...r, rough: !!(i && little) };
    if (r.score >= GOOD) break;
  }
  if (best.rough && best.score >= 40) best = await attempt(canvas, best);
  if (best.deg && best.score < 50) best = { ...best, deg: 0 }; // どの向きでも読めないなら、写真は回さない
  if (best.deg % 180) lastTurn = best.deg;
  if (mode === 'auto' && !best.vertical && cjkRatio(plain(best.lines)) < 0.35) {
    const w = await ocr(best.c, 'fra', cover ? 3 : 4);
    if (w.conf > best.conf - 8) best = { ...best, ...w };
  }
  const { c, rough, ...r } = best;
  if (cover) r.lines = r.lines.filter((l) => l.conf >= 50); // 絵の模様を字と読み違えたもの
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

/* ---------- 一枚 ---------- */
// 種類を見分けながら読む。kind を渡せば、その種類として読む。返す photo は、正しい向きに起こした写真
export async function readPhoto(photo, kind = '', mode = 'auto') {
  const code = await barcode(photo);
  if (code && !kind) return { photo, kind: 'code', code, lines: [], vertical: false };
  if (kind === 'code') { const r = code ? { lines: [] } : await readPage(photo, mode); return { photo, kind, code: code || findIsbn(plain(r.lines)), lines: [], vertical: false }; }
  let r = kind === 'cover' ? null : await readPage(photo, mode);
  kind ||= kindOf(r.lines);
  if (kind === 'cover') { const c = await readPage(photo, mode, true, r?.score >= GOOD ? { deg: r.deg, lang: r.vertical ? 'jpn_vert' : 'jpn' } : null); if (!r || c.lines.length) r = c; }
  return { photo: r.deg ? await turn(photo, r.deg) : photo, kind, code, lines: r.lines, vertical: r.vertical };
}

/* ---------- 一冊 ---------- */
// 読み終えた写真から、一冊の書誌を組み立てる
export function assemble(got) {
  const of = (k) => got.filter((p) => p.kind === k), pages = of('page'), covers = of('cover');
  const lines = pages.flatMap((p) => p.lines), front = covers.flatMap((p) => p.lines);
  const r = pages.length ? parseBook(lines, front, pages[0].vertical) : parseCover(front, !!covers[0]?.vertical);
  const code = [...of('code'), ...pages, ...covers].map((p) => p.code).find(Boolean);
  // 奥付に ISBN がないのにバーコードがあるときは、別の本の写真が混ざっているかもしれない。目録の書名と合えば消える（merge）
  if (pages.length && !r.fields.ISBN && of('code').some((p) => p.code)) r.doubts.match = '奥付にISBNが見当たりません。バーコードが同じ本のものか確かめてください';
  if (code && (!r.fields.ISBN || to13(r.fields.ISBN) !== to13(code))) { r.fields.ISBN = code; delete r.doubts.ISBN; }
  r.fields.language ||= languageOf(r.fields.ISBN);
  const text = [lines.length && plain(lines), front.length && '［書影］\n' + plain(front)].filter(Boolean).join('\n\n');
  return { ...r, text };
}
// 初めから読み直す。起こした写真（cover と pages）も一緒に返す
export async function readBook({ cover, more = [], pages = [], codes = [] }, mode = 'auto', say = () => {}) {
  const got = [];
  for (const b of codes) { say('バーコードを読んでいます'); got.push(await readPhoto(b, 'code')); }
  for (const [i, b] of pages.entries()) {
    say(pages.length > 1 ? `奥付を読んでいます（${i + 1}／${pages.length}枚目）` : '奥付を読んでいます');
    got.push(await readPhoto(b, 'page', mode));
  }
  for (const b of [cover, ...more]) if (b) { say('書影を読んでいます'); got.push(await readPhoto(b, 'cover', pages.length ? 'auto' : mode)); } // more は標題紙など、二枚目からの書影
  return { cover: got.find((p) => p.kind === 'cover')?.photo || null, pages: got.filter((p) => p.kind === 'page').map((p) => p.photo), got: got.map(({ photo, ...p }) => p) };
}
