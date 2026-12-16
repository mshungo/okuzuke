// 未登録の本を、Zotero の「クリップボードからインポート」で読める RIS 形式にする
const one = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const ROLE = { author: 'AU', editor: 'A3', translator: 'A4' }; // Zotero は単行本の A3 を編者、A4 を訳者と読む

export function toRis(f, tags = []) {
  const out = [['TY', 'BOOK'], ['TI', f.title]];
  for (const c of f.creators) {
    const name = c.name ? one(c.name) : [c.lastName, c.firstName].map(one).filter(Boolean).join(', ');
    if (!name) continue;
    if (ROLE[c.creatorType]) out.push([ROLE[c.creatorType], name]);
    else out.push(['N1', `協力 ${name}`]);
  }
  out.push(['PB', f.publisher], ['PY', f.date], ['CY', f.place], ['ET', f.edition], ['T2', f.series], ['M1', f.seriesNumber], ['VL', f.volume], ['SP', f.numPages], ['SN', f.ISBN], ['LA', f.language]);
  for (const t of tags) out.push(['KW', t]);
  return out.filter(([, v]) => one(v)).map(([k, v]) => `${k}  - ${one(v)}\r\n`).join('') + 'ER  - \r\n';
}
