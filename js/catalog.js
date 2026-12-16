// 奥付で足りなかったときだけ、ISBN を公開の図書館目録に照らす。送るのは ISBN だけ。鍵は要らない。
import { isbnGroup, to13, to10, splitName, westernName } from './parse.js';
import { CJK } from './lines.js';

const get = async (url, type) => {
  let r;
  for (let i = 0; i < 3; i++) { // 目録は混むと断ったり黙ったりするので、少し待って頼み直す
    if (i) await new Promise((ok) => setTimeout(ok, 800 * i));
    const t = Date.now();
    r = await fetch(url, { signal: AbortSignal.timeout(15000) }).catch(() => null);
    if (r?.ok || r?.status === 404 || Date.now() - t > 10000) break;
  }
  if (!r) throw new Error('つながりません');
  if (!r.ok) throw new Error(r.status);
  return type === 'json' ? r.json() : new DOMParser().parseFromString(await r.text(), 'text/xml');
};
const year = (s) => (String(s || '').match(/(?:1[5-9]|20)\d\d/) || [''])[0];
// 「シャルチエ, ロジェ, 1945-」の形
const heading = (s) => {
  const p = s.split(/[,，]\s*/).filter((x) => x && !/\d/.test(x));
  return p.length > 1 ? { lastName: p[0], firstName: p[1] } : { name: p[0] || s };
};
const joined = (c) => (c.name || c.lastName + c.firstName).replace(/[\s・]/g, '');

async function ndl(isbn) {
  const x = await get(`https://ndlsearch.ndl.go.jp/api/opensearch?isbn=${to13(isbn)}`);
  const item = x.querySelector('item');
  if (!item) return null;
  const all = (n) => [...item.getElementsByTagName(n)].map((e) => e.textContent.trim());
  const resp = all('author')[0] || ''; // 「阿部, 幸大, 1987-,阿部幸大 著」
  const creators = all('dc:creator').map((s) => {
    const h = heading(s), j = joined(h);
    const role = resp.replace(/\s/g, '').split(j)[1] || '';
    return { creatorType: /^[^,，]{0,3}?(訳|監訳)/.test(role) ? 'translator' : /^[^,，]{0,3}?(編|監修)/.test(role) ? 'editor' : 'author', ...h };
  });
  const series = (all('dcndl:seriesTitle')[0] || '').split(/\s*;\s*/);
  const vol = all('dcndl:volume')[0] || '';
  return { source: '国立国会図書館サーチ', title: all('dc:title')[0] + (vol && !/^\d+$/.test(vol) ? ' ' + vol : ''), volume: /^\d+$/.test(vol) ? vol : '', creators, publisher: all('dc:publisher')[0] || '', date: year(all('dcterms:issued')[0] || all('dc:date')[0]), series: series[0] || '', seriesNumber: series[1] || '', edition: all('dcndl:edition')[0] || '', numPages: ((all('dc:extent')[0] || '').match(/(\d+)\s*p/) || [])[1] || '' };
}
// openBD の人名。「阿部, 幸大, 1987-」「Ｂｅｒｇｓｏｎ，Ｈｅｎｒｉ」「真方／敬道」「伊奈 正人」「C・ライト・ミルズ」と、形がまちまち
export function bdPeople(list) {
  const coded = list.some((c) => c.ContributorRole?.length);
  let foreign = false;
  const creators = list.map((c) => {
    const p = (c.PersonName?.content || '').normalize('NFKC').split(/\s*[,\/]\s*/).filter((x) => x && !/\d/.test(x));
    if (!p.length) return null;
    const { guessed, ...n } = p.length > 1 ? { lastName: p[0], firstName: p[1] } : splitName(p[0]) || { name: p[0] };
    const role = c.ContributorRole?.[0] || '', japanese = /[\p{Script=Han}\p{Script=Hiragana}]/u.test(p.join(''));
    // 役割の書かれていない本は、外国の著者のあとに並ぶ日本の名前を訳者とみる
    const type = role ? (role === 'B06' ? 'translator' : role[0] === 'B' ? 'editor' : 'author') : foreign && japanese ? 'translator' : 'author';
    if (!japanese) foreign = true;
    return { creatorType: type, ...n };
  }).filter(Boolean);
  return { creators, guessedRoles: !coded && creators.length > 1 };
}
async function openbd(isbn) {
  const d = (await get(`https://api.openbd.jp/v1/get?isbn=${to13(isbn)}`, 'json'))[0];
  if (!d) return null;
  const s = d.summary;
  return { source: 'openBD', title: s.title, volume: s.volume && !s.series ? s.volume : '', ...bdPeople(d.onix?.DescriptiveDetail?.Contributor || []), publisher: s.publisher, date: year(s.pubdate), series: (s.series || '').replace(/^\[|\]$/g, ''), seriesNumber: s.series ? s.volume || '' : '' };
}
async function bnf(isbn) {
  const ask = async (n) => {
    const x = await get(`https://catalogue.bnf.fr/api/SRU?version=1.2&operation=searchRetrieve&recordSchema=unimarcXchange&maximumRecords=1&query=${encodeURIComponent(`bib.isbn all "${n}"`)}`);
    return [...x.getElementsByTagName('*')].filter((e) => e.localName === 'datafield');
  };
  const t13 = to13(isbn), t10 = to10(isbn);
  let f = await ask(t13);
  if (!f.length && t10) f = await ask(t10); // 2007年より前の本は10桁で載っている
  if (!f.length) return null;
  const sub = (tag, code) => f.filter((e) => e.getAttribute('tag') === tag).map((e) => [...e.children].filter((c) => c.getAttribute('code') === code).map((c) => c.textContent.trim()));
  const one = (tags, code) => { for (const t of tags) { const v = sub(t, code).flat()[0]; if (v) return v.replace(/^\[|\]$/g, ''); } return ''; };
  const creators = f.filter((e) => /^70[0-2]$/.test(e.getAttribute('tag'))).map((e) => {
    const g = (c) => [...e.children].find((x) => x.getAttribute('code') === c)?.textContent.trim() || '';
    const type = { '070': 'author', 730: 'translator', 340: 'editor', 650: 'editor', '080': 'contributor', 205: 'contributor' }[g('4')] || 'author';
    return g('b') ? { creatorType: type, lastName: g('a'), firstName: g('b') } : { creatorType: type, name: g('a') };
  });
  const sub200 = sub('200', 'e').flat().join(', ');
  return { source: 'BnF Catalogue général', title: one(['200'], 'a') + (sub200 ? ' : ' + sub200 : ''), creators, publisher: one(['210', '214'], 'c'), place: one(['210', '214'], 'a'), date: year(one(['210', '214'], 'd')), series: one(['225', '410'], 'a') || one(['410'], 't'), seriesNumber: one(['225', '410'], 'v'), numPages: (one(['215'], 'a').match(/(\d+)\s*p/) || [])[1] || '', language: { fre: 'fr', eng: 'en', ger: 'de', ita: 'it', spa: 'es' }[one(['101'], 'a')] || '' };
}
async function openLibrary(isbn) {
  const k = `ISBN:${to13(isbn)}`;
  const d = (await get(`https://openlibrary.org/api/books?bibkeys=${k}&jscmd=data&format=json`, 'json'))[k];
  if (!d) return null;
  return { source: 'Open Library', title: d.title + (d.subtitle ? ' : ' + d.subtitle : ''), creators: (d.authors || []).map((a) => ({ creatorType: 'author', ...westernName(a.name) })), publisher: d.publishers?.[0]?.name || '', place: d.publish_places?.[0]?.name || '', date: year(d.publish_date), numPages: String(d.number_of_pages || '') };
}

// 国会図書館は、初めて聞かれた本だと十秒ほどかかり、続けて聞くと断る。すぐ返る openBD を先にし、載っていない本だけ一冊ずつ聞く
let queue = Promise.resolve();
const ndlInTurn = (isbn) => { const r = queue.then(() => ndl(isbn)); queue = r.catch(() => {}); return r; };

export async function lookup(isbn) {
  const g = isbnGroup(isbn);
  let failed = 0;
  const ask = (f) => f(isbn).then((r) => (r?.title ? r : null), () => { failed++; return null; });
  let rec;
  if (g === '4') rec = (await ask(openbd)) || (await ask(ndlInTurn));
  else {
    // 二か所に同時に聞き、詳しいほうを二秒半だけ待つ
    const [first, second] = (g === '2' ? [bnf, openLibrary] : [openLibrary, bnf]).map(ask);
    rec = (await Promise.race([first, new Promise((ok) => setTimeout(ok, 2500))])) || (await second) || (await first);
  }
  if (!rec && failed) throw new Error('目録につながりませんでした'); // 「載っていない」とは区別する
  return rec;
}

/* ---------- 照らし合わせ ---------- */
const norm = (s) => s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}ー一]/gu, '');
export function alike(a, b) {
  a = norm(a); b = norm(b);
  if (!a || !b) return 0;
  if (a.startsWith(b) || b.startsWith(a)) return 0.95;
  const pairs = (s) => { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); m.set(k, (m.get(k) || 0) + 1); } return m; };
  const A = pairs(a), B = pairs(b);
  let hit = 0;
  for (const [k, n] of A) hit += Math.min(n, B.get(k) || 0);
  return (2 * hit) / Math.max(1, a.length + b.length - 2);
}

// 本に刷ってあるとおりを優先し、読めなかった所と怪しい所だけを目録で埋める
export function merge(f, d, rec) {
  const out = { ...f, creators: [...f.creators] }, left = { ...d };
  delete left.match; // 書名を比べるので、ここで決着がつく
  if (f.title && alike(f.title, rec.title) < 0.45) {
    left.title = `目録では「${rec.title}」です。どちらかが違う本かもしれません`;
    return { fields: out, doubts: left };
  }
  if (!f.title || d.title) out.title = rec.title;
  delete left.title;
  for (const k of ['publisher', 'date']) if ((!f[k] || d[k]) && rec[k]) { out[k] = rec[k]; delete left[k]; }
  for (const k of ['place', 'series', 'seriesNumber', 'edition', 'numPages', 'volume']) if (!out[k] && rec[k]) out[k] = rec[k];
  if (!out.language && rec.language) out.language = rec.language;
  if ((!f.creators.length || d.creators) && rec.creators.length) { out.creators = rec.creators.map((c) => ({ ...c })); delete left.creators; delete left.names; if (rec.guessedRoles) left.roles = '著者と訳者・編者の別は推定です'; }
  else if (d.names) {
    out.creators = out.creators.map((c) => {
      if (!c.guessed) return c;
      const hit = rec.creators.find((r) => r.lastName && CJK.test(r.lastName) && joined(r) === joined(c));
      return hit ? { ...c, lastName: hit.lastName, firstName: hit.firstName, guessed: false } : c;
    });
    if (!out.creators.some((c) => c.guessed)) delete left.names;
  }
  out.libraryCatalog = rec.source;
  return { fields: out, doubts: left };
}
