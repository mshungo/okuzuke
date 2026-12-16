// Zotero への登録。ここだけは Zotero の公式の窓口（api.zotero.org）を使う。
import { to13 } from './parse.js';
const API = 'https://api.zotero.org';

// later が付いた失敗は、あとで送り直せば通る見込みがあるもの（net は通信、key は鍵）
const fault = (message, status, later = '') => Object.assign(new Error(message), { status, later });

export class Zotero {
  constructor(key, userID) { this.key = key; this.userID = userID; }

  async call(path, opt = {}) {
    let r;
    try {
      r = await fetch(API + path, { signal: AbortSignal.timeout(30000), ...opt, headers: { 'Zotero-API-Key': this.key, 'Zotero-API-Version': '3', ...opt.headers } });
    } catch { throw fault('Zoteroにつながりませんでした', 0, 'net'); }
    if (r.status === 403) throw fault('Zoteroの鍵が無効か、書き込みが許可されていません', 403, 'key');
    if (r.status === 412) throw fault('Zotero側で先に変更されています。Zoteroで直してください', 412);
    if (r.status === 429 || r.status >= 500) throw fault('Zoteroが混み合っています', r.status, 'net');
    if (!r.ok) throw fault(`Zoteroの返事がエラーでした（${r.status}）`, r.status);
    return r;
  }
  get base() { return `/users/${this.userID}`; }

  static async check(key) {
    const z = new Zotero(key, 0);
    const d = await (await z.call('/keys/current')).json();
    if (!d.access?.user?.library || !d.access.user.write) throw new Error('この鍵には、ライブラリへの書き込みの許可がありません');
    return { userID: d.userID, username: d.username };
  }

  async collections() {
    const out = [];
    for (let start = 0; ; start += 100) {
      const r = await this.call(`${this.base}/collections?limit=100&start=${start}`);
      const page = await r.json();
      out.push(...page.map((c) => ({ key: c.key, name: c.data.name, parent: c.data.parentCollection || '' })));
      if (page.length < 100) break;
    }
    const tree = [];
    const walk = (parent, depth) => out.filter((c) => c.parent === parent).sort((a, b) => a.name.localeCompare(b.name, 'ja')).forEach((c) => { tree.push({ ...c, depth }); walk(c.key, depth + 1); });
    walk('', 0);
    return tree;
  }

  // 同じ本がすでにあるか。ISBN か、書名の一致で見る
  async find(fields) {
    const norm = (s) => s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
    const isbn = fields.ISBN && to13(fields.ISBN);
    const main = fields.title.split(' : ')[0];
    const seen = [];
    for (const q of [main.slice(0, 40)]) {
      const r = await this.call(`${this.base}/items/top?itemType=book&limit=50&q=${encodeURIComponent(q)}`);
      seen.push(...await r.json());
    }
    return seen.filter(({ data }) => {
      const codes = (data.ISBN || '').match(/[\dXx-]{10,17}/g) || [];
      if (isbn && codes.length) return codes.some((c) => to13(c) === isbn);
      return norm(data.title.split(' : ')[0]) === norm(main) && (!data.date || !fields.date || data.date.includes(fields.date));
    });
  }

  toItem(f, { collection, tags } = {}) {
    const item = { itemType: 'book', title: f.title, creators: f.creators.filter((c) => c.name || c.lastName).map((c) => (c.name ? { creatorType: c.creatorType, name: c.name } : { creatorType: c.creatorType, lastName: c.lastName, firstName: c.firstName || '' })) };
    for (const k of ['publisher', 'date', 'place', 'edition', 'series', 'seriesNumber', 'volume', 'numPages', 'ISBN', 'language', 'libraryCatalog']) item[k] = f[k] || '';
    if (collection !== undefined) item.collections = collection ? [collection] : [];
    if (tags !== undefined) item.tags = tags.map((tag) => ({ tag }));
    return item;
  }

  // token は本ごとに決めておく。返事が途切れてやり直しても二重に登録されない
  async create(item, token) {
    const r = await this.call(`${this.base}/items`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Zotero-Write-Token': token }, body: JSON.stringify([item]) });
    const d = await r.json();
    const ok = d.successful?.[0];
    if (!ok) throw new Error(d.failed?.[0]?.message || '登録できませんでした');
    return { key: ok.key, version: ok.version };
  }
  async update(key, version, item) {
    const r = await this.call(`${this.base}/items/${key}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'If-Unmodified-Since-Version': String(version) }, body: JSON.stringify(item) });
    return +r.headers.get('Last-Modified-Version');
  }
  trash(key, version) { return this.update(key, version, { deleted: 1 }); }

  // 写真を子の添付ファイルとして付ける。途中で切れたときは、作りかけの添付（made.key）から続ける
  async attach(parent, blob, title, filename, made) {
    made.token ||= newToken();
    made.key ||= (await this.create({ itemType: 'attachment', parentItem: parent, linkMode: 'imported_file', title, filename, contentType: 'image/jpeg', tags: [], relations: {} }, made.token).catch((e) => { if (!e.later) made.token = ''; throw e; })).key;
    const { key } = made;
    try {
      const md5 = SparkMD5.ArrayBuffer.hash(await blob.arrayBuffer());
      const form = (o) => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'If-None-Match': '*' }, body: new URLSearchParams(o) });
      const path = `${this.base}/items/${key}/file`;
      const a = await (await this.call(path, form({ md5, filename, filesize: blob.size, mtime: Date.now() }))).json();
      if (!a.exists) {
        if (!/^https:\/\/[\w.-]+\.amazonaws\.com\//.test(a.url)) throw fault('写真の送り先が想定と違います', 0);
        // 保管先は返事を読ませてくれないので no-cors で送り、届いたかは次の登録で Zotero に確かめてもらう
        await fetch(a.url, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': a.contentType }, body: new Blob([a.prefix, blob, a.suffix]) }).catch(() => { throw fault('写真を送れませんでした', 0, 'net'); });
        await this.call(path, form({ upload: a.uploadKey }));
      }
    } catch (e) {
      if (e.status === 412) return; // 前の回で届いていた
      if (e.later) throw e;
      // 中身のない添付を残さない
      made.key = made.token = '';
      const now = await this.call(`${this.base}/items/${key}`).then((r) => r.json()).catch(() => null);
      if (now) await this.call(`${this.base}/items/${key}`, { method: 'DELETE', headers: { 'If-Unmodified-Since-Version': String(now.version) } }).catch(() => {});
      throw e;
    }
  }
}
export const newToken = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
