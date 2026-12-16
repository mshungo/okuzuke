// 奥付で足りなかったときだけ、ISBN を公開の図書館目録に照らす。送るのは ISBN だけ。鍵は要らない。
import { isbnGroup, to13, westernName } from './parse.js';
import { CJK } from './lines.js';

const get = async (url, type) => {
  let r;
  for (let i = 0; i < 3; i++) { // 目録は混むと断ったり黙ったりするので、少し待って頼み直す
    if (i) await new Promise((ok) => setTimeout(ok, 1200 * i));
    r = await fetch(url, { signal: AbortSignal.timeout(12000) }).catch(() => null);
    if (r?.ok || r?.status === 404) break;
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
async function openbd(isbn) {
  const d = (await get(`https://api.openbd.jp/v1/get?isbn=${to13(isbn)}`, 'json'))[0];
  if (!d) return null;
  const s = d.summary;
  const creators = (s.author || '').split(/\s+/).filter(Boolean).map((a) => {
    const [n, role = ''] = a.split('／');
    return { creatorType: /訳/.test(role) ? 'translator' : /編|監修/.test(role) ? 'editor' : 'author', ...heading(n) };
  });
  return { source: 'openBD', title: s.title, volume: s.volume || '', creators, publisher: s.publisher, date: year(s.pubdate), series: s.series || '' };
}
async function bnf(isbn) {
  const ask = async (n) => {
    const x = await get(`https://catalogue.bnf.fr/api/SRU?version=1.2&operation=searchRetrieve&recordSchema=unimarcXchange&maximumRecords=1&query=${encodeURIComponent(`bib.isbn all "${n}"`)}`);
    return [...x.getElementsByTagName('*')].filter((e) => e.localName === 'datafield');
  };
  const t13 = to13(isbn), t10 = isbn.replace(/-/g, '');
  let f = await ask(t13);
  if (!f.length && t10 !== t13) f = await ask(t10);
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

export async function lookup(isbn) {
  const g = isbnGroup(isbn);
  const order = g === '4' ? [ndl, openbd] : g === '2' ? [bnf, openLibrary] : [openLibrary, bnf];
  let failed = 0;
  for (const f of order) {
    try { const r = await f(isbn); if (r?.title) return r; } catch { failed++; }
  }
  if (failed) throw new Error('目録につながりませんでした'); // 「載っていない」とは区別する
  return null;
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
  if ((!f.creators.length || d.creators) && rec.creators.length) { out.creators = rec.creators.map((c) => ({ ...c })); delete left.creators; delete left.names; }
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
