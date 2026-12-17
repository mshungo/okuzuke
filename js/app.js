import { readBook, readPhoto, glance, warm, warmCode, still, upright, assemble, shrink, turn } from './reader.js';
import { watch, frame } from './live.js';
import { group } from './sort.js';
import { doubts, to13, typedIsbn } from './parse.js';
import { lookup, merge } from './catalog.js';
import { Zotero, newToken } from './zotero.js';
import { toRis } from './ris.js';
import * as store from './store.js';
const { prefs } = store;

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const zotero = () => new Zotero(prefs.key, prefs.userID);
let books = [], openId = '';
const urls = new Map();
const setCover = (b, blob) => { if (b.cover === blob) return; b.cover = blob; if (urls.has(b.id)) { URL.revokeObjectURL(urls.get(b.id)); urls.delete(b.id); } };
const urlOf = (b) => { if (!b.cover) return ''; if (!urls.has(b.id)) urls.set(b.id, URL.createObjectURL(b.cover)); return urls.get(b.id); };

/* ---------- 撮影。何の写真かは問わずに受け取り、読んでから種類と本ごとに分ける ---------- */
// 手で打った番号も、photo が null の code として同じ列に並べる
// 写真 { id, tray, at, photo, kind, code, rec, lines, vertical, join, fixed, todo, error }。todo は、まだ字を読んでいない印。画面を閉じても残るよう、一枚ずつ端末に置く
let tray = [], picked = '';
const KIND = { cover: '書影', page: '奥付', code: 'バーコード' };
const shotUrls = new Map();
const shotUrl = (p) => { const u = shotUrls.get(p.id); if (u?.blob === p.photo) return u.url; if (u) URL.revokeObjectURL(u.url); const url = URL.createObjectURL(p.photo); shotUrls.set(p.id, { blob: p.photo, url }); return url; };
const full = () => { $('#say').textContent = 'この端末に記録を残せませんでした。空き容量を確かめてください。'; };
const keepShot = (p) => store.put(p).catch(full);
async function forget(p) {
  tray = tray.filter((x) => x !== p);
  const u = shotUrls.get(p.id);
  if (u) { URL.revokeObjectURL(u.url); shotUrls.delete(p.id); }
  await store.del(p.id).catch(() => {});
}

$('#shot').onclick = warm;
function take(shot) {
  const p = { id: newToken(), tray: true, at: Math.max(Date.now(), (tray.at(-1)?.at || 0) + 1), ...shot };
  tray.push(p);
  askRecord(p);
  keepShot(p);
}
let shots = Promise.resolve(), coming = 0; // 続けて入れても、入れた順に受け取る
$('#shot').onchange = (e) => {
  const files = [...e.target.files].sort((a, b) => a.lastModified - b.lastModified); // まとめて選んだ写真は撮った順に並べる
  e.target.value = '';
  coming += files.length;
  for (const f of files) {
    $('#say').textContent = '写真を受け取っています';
    shots = shots.then(async () => {
      take(await glance(f));
      if (!--coming) $('#say').textContent = '';
    }).catch((err) => { coming--; $('#say').textContent = err.message; }).then(() => { drawTray(); sortShots(); });
  }
};

/* かざして読むか、番号を打つ。eye は開いている画面で、code はいちばん新しく入れた本、n は入れた冊数、seen と at はカメラに最後に映った番号と時刻、
   hold は番号を打ったときに映っていた本、blind はカメラが使えない理由、typo は打った番号の直し方 */
let eye = null;
const dialog = $('#live');
$('#openLive').onclick = async () => {
  if (eye) return;
  const mine = eye = { off: new AbortController(), code: '', n: 0, seen: '', at: 0, hold: '', blind: '', typo: '' };
  warmCode();
  $('#say').textContent = '';
  $('#isbn').value = '';
  dialog.showModal();
  drawLive();
  try { await watch($('#view'), mine.off.signal, caught); } catch (err) { if (eye === mine) { mine.blind = err.message; drawLive(); $('#isbn').focus(); } } // カメラがなくても、番号は打てる
};
const shotOf = (code) => tray.find((p) => p.kind === 'code' && p.code && to13(p.code) === code);
async function caught(code, canvas) {
  const mine = eye;
  if (!mine) return;
  if (canvas) {
    const same = code === mine.hold && performance.now() - mine.at < 2000; // 番号を打ったあとも前の本が映り続けているだけなら、戻らない
    Object.assign(mine, { seen: code, at: performance.now() });
    if (same) return;
    mine.hold = '';
  }
  if (mine.code === code) return; // まだ同じ本が映っている
  Object.assign(mine, { code, typo: '' });
  if (canvas) navigator.vibrate?.(60);
  if (shotOf(code)) { drawLive(); return; } // 前に読んだ本に戻った
  mine.n++;
  coming++;
  drawLive();
  try { take({ photo: canvas ? await still(canvas, 1600) : null, kind: 'code', code, lines: [], vertical: false, todo: false }); } catch (err) { $('#say').textContent = err.message; }
  coming--;
  drawTray();
}
$('#typeIsbn').onsubmit = (e) => {
  e.preventDefault();
  const input = $('#isbn');
  if (!eye || !input.value.trim()) return;
  const { isbn, why = '' } = typedIsbn(input.value);
  eye.typo = why;
  if (!isbn) { drawLive(); return; }
  input.value = '';
  if (matchMedia('(pointer: coarse)').matches) input.blur(); // 画面の鍵盤をしまって、書名を見せる
  eye.hold = eye.seen;
  if (eye.code === isbn) drawLive(); else caught(isbn);
};
$('#isbn').oninput = () => { if (eye?.typo) { eye.typo = ''; drawLive(); } };
$('#snap').onclick = async () => {
  const of = eye?.code, c = of && frame($('#view'));
  if (!c) return;
  $('#snap').disabled = true;
  coming++;
  try {
    const photo = await still(c, 1920), old = tray.find((p) => p.of === of);
    if (old) await forget(old); // 撮り直し
    take({ photo, kind: 'cover', fixed: true, of, code: '', lines: [], vertical: false, todo: true });
  } catch (err) { $('#caught').textContent = err.message; }
  coming--;
  drawTray();
};
function drawLive() {
  if (!eye) return;
  const p = eye.code && shotOf(eye.code), rec = p && recordOf(group(tray).find((g) => g.includes(p))), front = eye.code && tray.some((x) => x.of === eye.code);
  $('#caught').textContent = rec ? rec.title : eye.code ? `ISBN ${eye.code}` : '';
  $('#caughtBy').textContent = rec ? [rec.creators.map(who).join('、'), rec.publisher, rec.date].filter(Boolean).join('、') : '';
  $('#liveSay').textContent = eye.typo || (!eye.code ? eye.blind || '裏表紙のバーコードを映してください'
    : p && !rec && !asking.has(p.id) ? (prefs.lookup === 'never' ? '番号を控えました' : p.rec === null ? '目録に載っていません。あとで奥付を撮って足してください' : '目録につながりません。あとで調べ直します')
    : !rec ? '目録を調べています。待たずに次の本へ進めます'
    : eye.blind ? '次の本の番号を入れてください'
    : front ? '書影を撮りました。次の本を映してください' : '次の本を映すか、表紙を映して書影を撮ってください');
  $('#liveSay').classList.toggle('alert', !!eye.typo);
  $('#view').hidden = $('#snap').hidden = !!eye.blind;
  $('#snap').disabled = !p;
  $('#snap').textContent = front ? '書影を撮り直す' : '書影を撮る';
  $('#liveEnd').textContent = eye.n ? `終わる（${eye.n}冊）` : '終わる';
}
$('#liveEnd').onclick = () => dialog.close();
dialog.onclose = () => { // 端末の「戻る」で閉じたときも、ここでカメラを止める
  const n = eye?.n;
  eye?.off.abort();
  eye = null;
  sortShots();
  if (n) $('#go').scrollIntoView({ block: 'nearest' });
};
document.addEventListener('visibilitychange', () => { if (document.hidden && eye) dialog.close(); });

// バーコードの番号で目録を引く。rec は、見つかれば書誌、載っていなければ null、まだ聞けていなければ undefined
const asking = new Set(), slow = new Set(); // slow は、返事が遅いので待つのをやめたもの
const pending = (p) => asking.has(p.id) && !slow.has(p.id);
async function askRecord(p) {
  if (p.kind !== 'code' || !p.code || p.rec !== undefined || asking.has(p.id) || prefs.lookup === 'never') return;
  asking.add(p.id);
  const timer = setTimeout(() => { slow.add(p.id); drawTray(); sortShots(); }, 2500);
  const code = p.code;
  try { const rec = await lookup(code); if (p.code === code) p.rec = rec; } catch { /* 圏外。進めた先の一覧で、あとから調べ直す */ }
  clearTimeout(timer); asking.delete(p.id); slow.delete(p.id);
  if (!tray.includes(p)) return;
  await keepShot(p);
  drawTray();
  sortShots();
}
const recordOf = (g) => g.find((p) => p.rec)?.rec;
const settled = (g) => !!recordOf(g) || !g.some((p) => p.todo || pending(p)); // 目録で分かった本は、写真の字を読むのを待たない

// 字を読まずに進める本で書影が見当たらなければ、奥付と見込んだ一枚目を書影とみておく。違えば向きを直すときに分かる
const likelyCover = (g) => (recordOf(g) && !g.some((p) => p.kind === 'cover') && g.find((p) => p.todo && !p.fixed)) || null;

let sorting = false;
async function sortShots() {
  if (sorting) return;
  sorting = true;
  for (;;) {
    const gs = group(tray), todo = (l) => l.flat().find((p) => p.todo);
    // 書誌がまだ分からない本から読む。分かった本の写真は、手のすいたときに種類と向きを確かめる
    const p = todo(gs.filter((g) => !settled(g) && !g.some(pending))) // 目録の返事しだいで読まずに済むので、少し待つ
      || (!eye && todo(gs.filter(settled))); // カメラを見ている間は、急がない仕事で重くしない
    if (!p) break;
    const kind = p.fixed ? p.kind : '', was = p.kind;
    let r;
    try { r = { ...(await readPhoto(p.photo, { kind, guess: p.kind })), error: '' }; } catch (err) { r = { error: err.message }; }
    if (p.kind !== was) continue; // 読んでいる間に種類を直された
    Object.assign(p, r, { todo: false });
    if (!tray.includes(p)) continue; // 読んでいる間に消されたか、先に進んだ
    await keepShot(p);
    drawTray();
    askRecord(p);
  }
  sorting = false;
}

// 人が直したら、ほかの写真のいまの分け方も固めてから動かす
function freeze() {
  const gs = group(tray);
  gs.forEach((g) => g.forEach((p, i) => { p.join = i ? 'same' : 'new'; }));
  line(gs.flat());
  return gs;
}
function line(order) { tray = order; tray.forEach((x, i) => { x.at = Math.max(x.at, (tray[i - 1]?.at || 0) + 1); }); } // 並び順を at にも写す
async function rearrange(p, how) {
  const gs = freeze(), n = gs.findIndex((g) => g.includes(p)), g = gs[n], next = g[g.indexOf(p) + 1];
  if (how === 'split') p.join = 'new';
  else {
    if (p.join === 'new' && next) next.join = 'new';
    const rest = tray.filter((x) => x !== p);
    if (how === 'prev') { p.join = 'same'; rest.splice(rest.indexOf(gs[n - 1].at(-1)) + 1, 0, p); }
    if (how === 'next') { const to = gs[n + 1][0]; to.join = 'same'; p.join = 'new'; rest.splice(rest.indexOf(to), 0, p); }
    line(rest);
  }
  drawTray();
  await Promise.all(tray.map(keepShot));
}

function drawTray() {
  drawLive();
  const gs = group(tray), ready = gs.filter(settled), left = gs.filter((g) => !settled(g)).flat().filter((p) => p.todo || pending(p)).length;
  $('#tray').hidden = !tray.length;
  const pic = (p, _, g) => {
    const b = el('button', { type: 'button', className: 'photo', id: 'p' + p.id }, p.photo ? el('img', { src: shotUrl(p), alt: '' }) : el('b', { textContent: p.code }), el('span', { textContent: !p.photo ? '番号' : p.todo && !settled(g) ? '読み取り中' : KIND[p === likelyCover(g) ? 'cover' : p.kind] }));
    b.setAttribute('aria-expanded', picked === p.id);
    b.onclick = () => { picked = picked === p.id ? '' : p.id; drawTray(); document.getElementById('p' + p.id)?.focus(); };
    return b;
  };
  $('#groups').replaceChildren(...gs.map((g, n) => {
    const rec = recordOf(g), f = rec ? { title: rec.title } : assemble(g).fields, p = g.find((x) => x.id === picked);
    const li = el('li', {}, el('p', { className: 'guess', textContent: f.ISBN && !g.some((x) => x.kind === 'page') ? `ISBN ${f.ISBN}` : f.title || (f.ISBN ? `ISBN ${f.ISBN}` : '書名はまだ分かりません') }), el('div', { className: 'shots' }, ...g.map(pic)));
    if (p) li.append(fixer(p, g, n, gs.length));
    return li;
  }));
  $('#go').disabled = !ready.length || !!coming; // まとめて選んだ写真は、そろうまで待つ
  $('#go').textContent = coming ? '写真を受け取っています' : !ready.length ? `読み取っています（あと${left}枚）` : ready.length < gs.length ? `読めた分だけ進む（${ready.length}冊）` : `この分け方で進む（${gs.length}冊）`;
}
function fixer(p, g, n, count) {
  const btn = (text, fn, cls = '') => el('button', { type: 'button', textContent: text, className: cls, onclick: fn });
  const kinds = el('div', { className: 'acts' }, ...Object.entries(KIND).map(([k, t]) => {
    const b = btn(t, () => { if (p.kind === k) return; Object.assign(p, { kind: k, fixed: true, todo: true, code: '', rec: undefined }); keepShot(p); drawTray(); sortShots(); });
    b.setAttribute('aria-pressed', p.kind === k);
    return b;
  }));
  const moves = el('div', { className: 'acts' });
  if (g.indexOf(p) > 0) moves.append(btn('ここから別の本', () => rearrange(p, 'split')));
  if (n > 0) moves.append(btn('前の本に入れる', () => rearrange(p, 'prev')));
  if (n < count - 1) moves.append(btn('次の本に入れる', () => rearrange(p, 'next')));
  moves.append(btn('消す', async () => { freeze(); const next = g[g.indexOf(p) + 1]; if (p.join === 'new' && next) next.join = 'new'; await forget(p); drawTray(); await Promise.all(tray.map(keepShot)); }, 'plain'));
  const box = el('div', { className: 'fix' });
  if (p.error) box.append(el('p', { className: 'state alert', textContent: p.error }));
  if (p.photo) box.append(kinds); // 打った番号に、ほかの種類はない
  box.append(moves);
  return box;
}

$('#go').onclick = async () => {
  const gs = group(tray).filter(settled);
  if (!gs.length || coming) return;
  $('#go').disabled = true;
  let at = Date.now();
  for (const g of gs) {
    const likely = likelyCover(g);
    if (likely) likely.kind = 'cover';
    const of = (k) => g.filter((p) => p.kind === k).map((p) => p.photo), front = of('cover')[0];
    const b = { id: newToken(), token: newToken(), at: at++, cover: front ? await shrink(front, 1600) : null, more: of('cover').slice(1), pages: of('page'), codes: g.filter((p) => p.kind === 'code').map((p) => p.photo || p.code), got: g.filter((p) => !p.todo).map(({ kind, code, lines, vertical }) => ({ kind, code, lines, vertical })), rec: recordOf(g) || null, unread: g.some((p) => p.todo), askew: !!g.find((p) => p.kind === 'cover')?.todo, status: 'wait', mode: 'auto' };
    try { await store.put(b); } catch { full(); drawTray(); return; } // 残せなかった本の写真は消さない
    books.unshift(b);
    for (const p of g) await forget(p);
  }
  picked = '';
  drawTray();
  render();
  pump();
};

/* ---------- 読み取りから登録まで。一冊ずつ順に進める ---------- */
const minor = (k) => ['ISBN', 'names', 'roles', 'lookup'].includes(k); // これだけなら登録を止めない
const blank = () => ({ title: '', creators: [], publisher: '', date: '', place: '', edition: '', series: '', seriesNumber: '', ISBN: '', language: '' });
let busy = false;
async function pump() {
  if (busy) return;
  busy = true;
  let b;
  while ((b = books.filter((x) => x.status === 'wait').at(-1))) {
    b.status = 'reading';
    const say = (t) => { b.note = t; renderState(b); };
    try {
      if (!b.got) { // 読み直し。仕分けのときに読んだ結果があれば、それを使う
        const r = await readBook(b, b.mode, say);
        Object.assign(b, { got: r.got, pages: r.pages, more: r.more, unsorted: false });
        setCover(b, r.cover);
      }
      const r = assemble(b.got);
      Object.assign(b, { fields: r.fields, doubts: r.doubts, text: r.text, ask: false });
      const bare = !b.got.some((p) => p.kind === 'page') && b.got.some((p) => p.code); // 奥付はない（読んでいない）がバーコードはある
      const lacking = Object.keys(b.doubts).some((k) => k !== 'ISBN');
      if (lacking && b.fields.ISBN && prefs.lookup === 'need') {
        say('足りないところを目録で確かめています');
        try {
          const rec = b.rec || await lookup(b.fields.ISBN);
          if (rec && bare) { // 書影の文字より、バーコードから引いた目録のほうが確か
            const f = { ...blank(), ISBN: b.fields.ISBN, language: b.fields.language };
            Object.assign(b, merge(f, doubts(f), rec));
          } else if (rec) Object.assign(b, merge(b.fields, b.doubts, rec));
        } catch { b.ask = true; b.doubts.lookup = '目録につながりませんでした。次に開いたときに確かめ直します'; }
      } else if (bare && prefs.lookup === 'never') b.doubts.lookup = 'バーコードから書名を引くには、設定で図書館目録との照合を使うようにしてください';
      if (b.unread && Object.keys(b.doubts).some((k) => !minor(k))) { // 目録だけでは足りないので、読まずにおいた写真も読む
        Object.assign(b, { unread: false, askew: false, got: null, unsorted: true, status: 'wait' });
        continue;
      }
      if (!b.ask) b.got = null;
      if (b.key) { b.status = 'done'; b.dirty = true; } // 登録済みの本を読み直したとき
      else {
        b.status = 'check';
        if (prefs.auto && Object.keys(b.doubts).every(minor)) {
          if (prefs.key) await register(b, say); else b.later = 'key';
        }
      }
    } catch (err) {
      b.status = b.key ? 'done' : 'check';
      b.fields ??= blank();
      b.doubts ??= doubts(b.fields);
      b.error = err.message;
    }
    b.note = '';
    await keep(b);
    render();
  }
  for (const x of books.filter((y) => y.askew && y.status === 'check')) { // 書誌を全部出してから、書影の向きを直す
    await straighten(x, (t) => { x.note = t; renderState(x); });
    x.note = '';
    render();
  }
  busy = false;
  if (books.some((x) => x.status === 'wait')) pump(); // その間に足された本
}

/* ---------- 送れなかった本は、次に開いたとき、電波が戻ったとき、Zoteroにつないだときに送り直す ---------- */
const waiting = (b) => !b.note && ((b.status === 'check' && b.later) || (b.status === 'done' && b.photosLater));
let sending = false;
async function flush() {
  if (sending || !prefs.key || navigator.onLine === false || !books.some(waiting)) return;
  sending = true;
  for (const b of books.filter(waiting).reverse()) {
    if (!books.includes(b) || !waiting(b)) continue;
    const say = (t) => { b.note = t; renderState(b); };
    if (b.status === 'done') await attachPhotos(b, say);
    else await register(b, say, b.force).catch((err) => { b.error = err.message; });
    b.note = '';
    await keep(b);
    render();
    if (b.later || b.photosLater) break; // まだ通じないので、次の機会に回す
  }
  sending = false;
}
// 目録につながらなかった本を、もう一度照らす。手で直した本には触らない
function askAgain() {
  if (navigator.onLine === false) return;
  for (const b of books) if (b.ask && b.got && b.status === 'check') b.status = 'wait';
  return pump();
}
const again = () => Promise.resolve(askAgain()).then(flush);
addEventListener('online', again);
document.addEventListener('visibilitychange', () => { if (!document.hidden) again(); });

const keep = (b) => { const { note, ...rest } = b; return store.put(rest).catch(full); };

async function register(b, say = () => {}, force = false) {
  const z = zotero();
  b.error = '';
  try {
    if (!force || b.tried) {
      say('同じ本がないか確かめています');
      const found = await z.find(b.fields);
      // 前の回に届いていて、返事だけ受け取れなかった場合は、それをこの本の記録とする
      const mine = b.tried && found.find((x) => Date.parse(x.data.dateAdded) >= b.at);
      if (mine) Object.assign(b, { key: mine.key, version: mine.version });
      else if (found.length && !force) { b.same = { title: found[0].data.title, date: found[0].data.date }; b.later = ''; return; }
    }
    if (!b.key) {
      say('Zoteroに登録しています');
      b.tried = true;
      await keep(b);
      Object.assign(b, await z.create(z.toItem(b.fields, { collection: prefs.collection, tags: tags() }), b.token));
    }
  } catch (err) {
    if (!err.later) { b.later = ''; throw err; }
    b.later = err.later; b.force = force;
    return;
  }
  Object.assign(b, { status: 'done', same: null, dirty: false, later: '' });
  await keep(b);
  await attachPhotos(b, say);
}
const tags = () => prefs.tags.split(/[,、，]/).map((t) => t.trim()).filter(Boolean);
// 字を読まずに進めた本の書影は、あとから向きを直す。奥付を取り違えていたら入れ替える
async function straighten(b, say) {
  if (!b.askew || !b.cover) return;
  say('書影の向きを確かめています');
  try {
    const r = await upright(b.cover);
    if (r.kind === 'page') { b.pages.push(r.photo); setCover(b, b.more?.length ? await shrink(b.more.shift(), 1600) : null); } else setCover(b, r.photo);
  } catch { /* 向きが分からなければ、そのままにする */ }
  b.askew = false;
  await keep(b);
}
async function attachPhotos(b, say = () => {}) {
  if (prefs.attach !== 'none') await straighten(b, say);
  b.photosLater = false;
  b.made ??= {};
  const z = zotero(), name = b.fields.title.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
  const todo = [];
  if (prefs.attach !== 'none' && b.cover) todo.push([b.cover, '書影', `${name}_書影.jpg`]);
  if (prefs.attach === 'both') b.pages.forEach((p, i) => todo.push([p, i ? `奥付 ${i + 1}` : '奥付', `${name}_奥付${i ? i + 1 : ''}.jpg`]));
  b.attached ??= [];
  for (const [blob, title, file] of todo) {
    if (b.attached.includes(title)) continue;
    say(`${title}を添付しています`);
    try { await z.attach(b.key, title === '書影' ? blob : await shrink(blob, 2000, 0.8), title, file, (b.made[title] ??= {})); b.attached.push(title); } catch (err) {
      if (err.later) { b.photosLater = true; break; }
      b.error = `本は登録しましたが、${title}の写真は添付できませんでした`;
    }
  }
}

/* ---------- 一覧 ---------- */
const kata = (s) => /^[ァ-ヺー・]+$/.test(s || '');
const who = (c) => c.name || (/[A-Za-zÀ-ÿ]/.test(c.lastName) ? `${c.firstName} ${c.lastName}` : kata(c.lastName) && kata(c.firstName) ? `${c.firstName}・${c.lastName}` : `${c.lastName} ${c.firstName}`.trim());
const ROLE = { author: '著', editor: '編', translator: '訳', contributor: '協力' };
function stateOf(b) {
  if (b.note) return [b.note];
  if (b.status === 'wait') return ['順番を待っています'];
  if (b.status === 'reading') return ['読み取っています'];
  if (b.status === 'trashed') return ['Zoteroのゴミ箱に移しました'];
  if (b.error) return [b.error, true];
  if (b.status === 'hand') return ['手で入れました'];
  if (b.photosLater) return ['登録しました。写真は次に開いたときに添付します'];
  if (b.status === 'done') return b.dirty ? ['直したところがまだZoteroに入っていません', true] : [b.doubts?.names ? '登録しました。姓と名の切れ目を確かめてください' : b.doubts?.roles ? '登録しました。著者と訳者の別を確かめてください' : '登録しました'];
  if (b.same) return ['同じ本がすでにZoteroにあるようです', true];
  if (b.later === 'key') return [prefs.key ? 'Zoteroの鍵が使えません。設定でつなぎ直すと、自動で登録します' : '読み取りました。設定でZoteroにつなぐと、自動で登録します', true];
  if (b.later) return ['いまはZoteroにつながりません。次に開いたときに自動で登録します'];
  if (b.ask) return ['図書館目録につながりませんでした。次に開いたときに確かめ直します', true];
  if (!prefs.key) return ['読み取りました。登録するには、設定でZoteroにつないでください', true];
  return [Object.keys(b.doubts || {}).every(minor) ? '読み取りました。まだ登録していません' : '確かめてから登録してください', true];
}
function renderState(b) {
  const li = document.getElementById('b' + b.id);
  if (!li) return;
  const [t, alert] = stateOf(b), s = $('.state', li);
  s.textContent = t;
  s.classList.toggle('alert', !!alert);
}
function renderHead(li, b) {
  const f = b.fields;
  $('strong', li).textContent = f ? f.title || '（書名なし）' : '読み取り中の本';
  $('.by', li).textContent = f ? [f.creators.map((c) => `${who(c)} ${ROLE[c.creatorType] || ''}`).join('、'), [f.publisher, f.date].filter(Boolean).join('、')].filter(Boolean).join('　') : '';
}
const finished = (b) => (b.status === 'done' && !b.dirty && !b.photosLater) || b.status === 'trashed' || b.status === 'hand';

/* ---------- 手で入れるための書き出し ---------- */
const unsent = () => books.filter((b) => b.status === 'check' && b.fields?.title);
function renderHand() {
  const n = unsent().length;
  $('#hand').hidden = !n;
  $('#hand summary').textContent = `未登録の${n}冊を手で入れる`;
  $('#sendNow').hidden = !prefs.key || !books.some(waiting);
  $('#handDone').hidden = !unsent().some((b) => b.copied);
}
const risOf = (list) => list.map((b) => toRis(b.fields, tags())).join('');
async function mark(list) { for (const b of list) { b.copied = true; await keep(b); } renderHand(); }
async function copy(text, done) {
  const out = $('#handText'), say = $('#handSay');
  out.hidden = true;
  try { await navigator.clipboard.writeText(text); say.textContent = done; } catch {
    // コピーの許可が下りないときは古い方式を試し、それもだめなら選べる形で出す
    out.value = text; out.hidden = false; out.select();
    if (document.execCommand('copy')) { out.hidden = true; say.textContent = done; return; }
    say.textContent = '自動でコピーできませんでした。下の文字を選んでコピーしてください。';
  }
}
$('#copyRis').onclick = async () => { const l = unsent(); await copy(risOf(l), `${l.length}冊分をコピーしました。`); mark(l); };
$('#copyIsbn').onclick = async () => {
  const l = unsent().filter((b) => b.fields.ISBN);
  if (!l.length) { $('#handSay').textContent = 'ISBNのある本がありません。'; return; }
  await copy(l.map((b) => b.fields.ISBN).join(' '), `ISBNを${l.length}冊分コピーしました。`);
  mark(l);
};
$('#saveRis').onclick = () => {
  const l = unsent(), d = new Date(), p = (n) => String(n).padStart(2, '0');
  const a = el('a', { href: URL.createObjectURL(new Blob([risOf(l)], { type: 'application/x-research-info-systems' })), download: `奥付_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.ris` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  $('#handSay').textContent = `${l.length}冊分のファイルを作りました。`;
  mark(l);
};
$('#handDone').onclick = async () => {
  for (const b of unsent().filter((x) => x.copied)) { Object.assign(b, { status: 'hand', later: '', error: '', same: null }); await keep(b); }
  $('#handSay').textContent = ''; $('#handText').hidden = true;
  render();
};
$('#sendNow').onclick = flush;

function render() {
  $('#booksHead').hidden = !books.length;
  $('#clear').hidden = !books.some(finished);
  renderHand();
  $('#list').replaceChildren(...books.map((b) => {
    const li = $('#bookT').content.firstElementChild.cloneNode(true);
    li.id = 'b' + b.id;
    const src = urlOf(b);
    if (src) $('img', li).src = src;
    renderHead(li, b);
    const row = $('.row', li), det = $('.detail', li);
    const open = openId === b.id && !!b.fields && b.status !== 'reading' && b.status !== 'wait';
    row.setAttribute('aria-expanded', open);
    row.onclick = () => { openId = openId === b.id ? '' : b.id; render(); };
    if (open) { det.hidden = false; det.append(form(b)); }
    return li;
  }));
  books.forEach(renderState);
}

/* ---------- 一冊の中身 ---------- */
function form(b) {
  const f = b.fields, box = el('div');
  let upd = null;
  const touch = () => {
    b.ask = false; b.got = null;
    if (b.status === 'done') b.dirty = true;
    b.same = null;
    keep(b);
    renderState(b);
    const li = document.getElementById('b' + b.id);
    if (li) renderHead(li, b);
    if (upd) upd.disabled = !b.dirty;
  };
  const items = Object.values(b.doubts || {});
  if (b.same) items.unshift(`Zoteroに「${b.same.title}」${b.same.date ? `（${b.same.date}）` : ''}があります。別の本なら、このまま登録できます`);
  if (items.length && b.status !== 'trashed' && b.status !== 'hand') box.append(el('ul', { className: 'doubts' }, ...items.map((t) => el('li', { textContent: t }))));

  const field = (k, name, opt = {}) => {
    const input = el('input', { value: f[k] || '', ...opt });
    input.onchange = () => { f[k] = input.value.trim(); delete b.doubts[k]; if (k === 'ISBN') delete b.doubts.match; touch(); };
    return el('label', { className: b.doubts?.[k] ? 'doubt' : '' }, name, input);
  };
  box.append(field('title', '書名'));

  const people = el('fieldset', { className: 'people' }, el('legend', { textContent: '著者・訳者など（姓、名の順）' }));
  f.creators.forEach((c, i) => {
    const sel = el('select', { ariaLabel: '役割' }, ...Object.entries({ author: '著者', editor: '編者', translator: '訳者', contributor: '協力者' }).map(([v, t]) => el('option', { value: v, textContent: t, selected: v === c.creatorType })));
    const l = el('input', { value: c.name || c.lastName || '', ariaLabel: '姓' }), n = el('input', { value: c.firstName || '', ariaLabel: '名' });
    sel.onchange = l.onchange = n.onchange = () => {
      const a = l.value.trim(), z = n.value.trim();
      f.creators[i] = z ? { creatorType: sel.value, lastName: a, firstName: z } : { creatorType: sel.value, name: a };
      delete b.doubts.names; delete b.doubts.roles; delete b.doubts.creators;
      touch();
    };
    people.append(el('div', { className: 'person' }, sel, l, n, el('button', { type: 'button', textContent: '削除', onclick: () => { f.creators.splice(i, 1); touch(); render(); } })));
  });
  people.append(el('button', { type: 'button', className: 'plain', textContent: '一人足す', onclick: () => { f.creators.push({ creatorType: 'author', name: '' }); render(); } }));
  box.append(people, el('div', { className: 'pair' },
    field('publisher', '発行所'), field('date', '発行年', { inputMode: 'numeric' }), field('place', '発行地'), field('edition', '版'),
    field('series', '叢書'), field('seriesNumber', '叢書番号'), field('ISBN', 'ISBN'), field('language', '言語')));

  const acts = el('div', { className: 'acts' });
  const act = (text, cls, fn) => {
    const x = el('button', { type: 'button', className: cls, textContent: text });
    x.onclick = async () => {
      x.disabled = true;
      try { await fn((t) => { b.note = t; renderState(b); }); } catch (err) { b.error = err.message; }
      b.note = '';
      if (books.includes(b)) await keep(b);
      render();
    };
    acts.append(x);
    return x;
  };
  if (b.status === 'check') {
    act(b.same ? 'それでも登録する' : 'Zoteroに登録する', 'main', (say) => {
      if (!f.title) throw new Error('書名を入れてください');
      if (!prefs.key) { Object.assign(b, { later: 'key', force: !!b.same, error: '' }); toggleSettings(true); return; }
      return register(b, say, !!b.same);
    });
    if (f.title) act('この本をコピー', 'plain', async () => { $('#hand').open = true; await copy(risOf([b]), `「${f.title}」をコピーしました。`); await mark([b]); $('#hand').scrollIntoView({ block: 'nearest' }); });
    act('一覧から消す', 'plain', () => drop([b]));
  }
  if (b.status === 'done') {
    upd = act('Zoteroの記録を直す', 'main', async (say) => {
      say('直しています');
      const z = zotero();
      b.version = await z.update(b.key, b.version, z.toItem(f));
      b.dirty = false; b.error = '';
    });
    upd.disabled = !b.dirty;
    if (/添付できません/.test(b.error || '')) act('写真の添付をやり直す', '', async (say) => { b.error = ''; await attachPhotos(b, say); });
    act('登録を取り消す', 'plain', async (say) => { say('取り消しています'); await zotero().trash(b.key, b.version); b.status = 'trashed'; b.error = ''; });
    acts.append(el('a', { href: `https://www.zotero.org/${encodeURIComponent(prefs.username.toLowerCase().replace(/\s+/g, '_'))}/items/${b.key}`, target: '_blank', rel: 'noopener', textContent: 'Zoteroで見る' }), el('a', { href: `zotero://select/library/items/${b.key}`, textContent: 'Zoteroアプリで開く' }));
  }
  box.append(acts);

  if (b.status !== 'trashed' && b.status !== 'hand' && (b.pages?.length || b.cover || b.codes?.length)) {
    const mode = el('select', { ariaLabel: '読み方' }, ...Object.entries({ auto: '自動で見分ける', yoko: '横書き', tate: '縦書き', western: '欧文' }).map(([v, t]) => el('option', { value: v, textContent: t, selected: v === b.mode })));
    const reread = () => { Object.assign(b, { mode: mode.value, status: 'wait', got: null, rec: null, unread: false, askew: false, ask: false, error: '', same: null, later: '', copied: false }); keep(b); render(); pump(); };
    const file = el('input', { type: 'file', accept: 'image/*' });
    file.onchange = async () => {
      if (!file.files[0]) return;
      try { b.pages.push(await shrink(file.files[0], 3000, 0.9)); reread(); } catch (err) { b.error = err.message; renderState(b); }
    };
    const spin = el('button', { type: 'button', textContent: '書影を回す', onclick: async () => { spin.disabled = true; setCover(b, await turn(b.cover, 90)); await keep(b); render(); } });
    spin.hidden = !b.cover || b.status !== 'check';
    box.append(el('div', { className: 'acts' }, spin, mode, el('button', { type: 'button', textContent: '読み直す', onclick: reread }), el('label', { className: 'file' }, '写真を足して読み直す', file)));
  }
  if (b.text) box.append(el('details', {}, el('summary', { textContent: '読み取った文字' }), el('pre', { textContent: b.text })));
  return box;
}
async function drop(which) {
  for (const b of which) {
    await store.del(b.id);
    if (urls.has(b.id)) { URL.revokeObjectURL(urls.get(b.id)); urls.delete(b.id); }
  }
  books = books.filter((b) => !which.includes(b));
}
$('#clear').onclick = async () => { await drop(books.filter(finished)); render(); };

/* ---------- 設定 ---------- */
function toggleSettings(on = $('#settings').hidden) {
  $('#settings').hidden = !on;
  $('#openSettings').setAttribute('aria-expanded', on);
  if (on) scrollTo(0, 0);
}
$('#openSettings').onclick = () => toggleSettings();
async function drawAccount() {
  const a = $('#account'), sel = $('#collection');
  $('#connect').hidden = !!prefs.key;
  a.hidden = !prefs.key;
  if (!prefs.key) return;
  a.replaceChildren(`${prefs.username} のライブラリにつながっています。 `, el('button', { className: 'plain', textContent: 'つながりを切る', onclick: () => { store.save({ key: '', userID: 0, username: '', collection: '' }); drawAccount(); render(); } }));
  try {
    const list = await zotero().collections();
    sel.replaceChildren(sel.options[0], ...list.map((c) => el('option', { value: c.key, textContent: '　'.repeat(c.depth) + c.name })));
  } catch {
    // 圏外のときも、前に選んだ行き先は変えない
    if (prefs.collection) sel.append(el('option', { value: prefs.collection, textContent: '前に選んだコレクション' }));
  }
  sel.value = prefs.collection;
  if (sel.selectedIndex < 0) { sel.selectedIndex = 0; store.save({ collection: '' }); }
}
$('#keyForm').onsubmit = async (e) => {
  e.preventDefault();
  const key = $('#key').value.trim(), a = $('#account');
  try {
    store.save({ key, ...(await Zotero.check(key)) });
    $('#key').value = '';
    drawAccount();
    render();
    flush();
  } catch (err) { a.hidden = false; a.textContent = err.message; }
};
for (const k of ['collection', 'tags', 'attach', 'lookup']) {
  $('#' + k).value = prefs[k];
  $('#' + k).onchange = (e) => store.save({ [k]: e.target.value });
}
$('#auto').checked = prefs.auto;
$('#auto').onchange = (e) => store.save({ auto: e.target.checked });

/* ---------- はじめ ---------- */
const kept = await store.all().catch(() => []);
tray = kept.filter((p) => p.tray).sort((a, b) => a.at - b.at);
books = kept.filter((b) => !b.tray && b.id !== 'draft').sort((a, b) => b.at - a.at);
const draft = kept.find((b) => b.id === 'draft'); // 前の版で撮りかけだった書影
if (draft) {
  if (draft.cover) { const p = { id: newToken(), tray: true, at: Date.now(), photo: draft.cover, kind: '', todo: true }; tray.push(p); await keepShot(p); }
  await store.del('draft').catch(() => {});
}
for (const b of books) if (b.status === 'reading') b.status = 'wait'; // 途中で閉じた分は読み直す
for (const p of tray) if (!p.kind) Object.assign(p, { kind: 'page', lines: [] }); // 前の版で読みかけだった写真
tray.forEach(askRecord);
drawTray();
sortShots();
drawAccount();
render();
again();
if (!prefs.key && !books.length && !tray.length) toggleSettings(true);
navigator.storage?.persist?.();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
