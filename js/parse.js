// 奥付・標題紙裏・表紙の文字から書誌を拾う。通信も AI も使わず、決まりごとだけで読む。
import { CJK, cjkRatio } from './lines.js';

/* ---------- ISBN ---------- */
export function isbnOk(s) {
  const d = s.replace(/[^\dX]/gi, '').toUpperCase();
  if (/^\d{9}[\dX]$/.test(d)) return [...d].reduce((n, c, i) => n + (c === 'X' ? 10 : +c) * (10 - i), 0) % 11 === 0;
  if (/^97[89]\d{10}$/.test(d)) return [...d].reduce((n, c, i) => n + +c * (i % 2 ? 3 : 1), 0) % 10 === 0;
  return false;
}
export function to13(s) {
  const d = s.replace(/[^\dX]/gi, '').toUpperCase();
  if (d.length === 13) return d;
  const b = '978' + d.slice(0, 9);
  return b + ((10 - ([...b].reduce((n, c, i) => n + +c * (i % 2 ? 3 : 1), 0) % 10)) % 10);
}
// 978 で始まる番号を十桁に直す。直せなければ空
export function to10(s) {
  const d = s.replace(/[^\dX]/gi, '').toUpperCase();
  if (d.length === 10) return d;
  if (!d.startsWith('978')) return '';
  const b = d.slice(3, 12), n = (11 - ([...b].reduce((t, c, i) => t + +c * (10 - i), 0) % 11)) % 11;
  return b + (n === 10 ? 'X' : n);
}
// 手で打った番号を読む。返り値は { isbn }（13桁）か、直してもらうための { why }
export function typedIsbn(s) {
  const t = s.normalize('NFKC').toUpperCase().replace(/ISBN(?:-?1[03](?!\d))?/g, ' '), d = t.replace(/[^\dX]/g, '');
  const long = findIsbn(t); // 「ISBN978-… C0095 ¥1200E」のように、うしろまで貼られたとき
  const hit = [d, d.length === 9 ? d + 'X' : ''].find(isbnOk) || (to13(long) === long.replace(/-/g, '') && long); // 数字だけの鍵盤では X が打てないので、略してよい
  if (hit) return { isbn: to13(hit) };
  if (d.length === 13 && !/^97[89]/.test(d)) return { why: 'ISBNは978か979で始まります。バーコードが二段なら、上の段の番号です' };
  if (d.length === 13 || d.length === 10) return { why: '番号が合いません。見直しても同じなら、奥付を撮ってください' };
  return { why: `ISBNは13桁か10桁です（いまは${d.length}桁）` };
}
export function findIsbn(text) {
  const t = text.normalize('NFKC').replace(/[‐-―−ー一]/g, '-');
  const found = [];
  const re = /(ISBN|1SBN|lSBN|I5BN|ISB[NM])?[\s:：(]*((?:97[89][-\s.]?)?[\dOoIl|][\dOoIl|Xx\-\s.]{8,16}[\dOoIl|Xx])/g;
  let m;
  while ((m = re.exec(t))) {
    if (!m[1] && !/^97[89]/.test(m[2])) { re.lastIndex = m.index + 1; continue; }
    const raw = m[2].replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/[\s.]+/g, '-').toUpperCase();
    for (const len of [13, 10]) {
      let n = 0, i = 0;
      while (i < raw.length && n < len) { if (/[\dX]/.test(raw[i])) n++; i++; }
      const cand = raw.slice(0, i);
      if (n === len && isbnOk(cand)) { found.push(cand.replace(/-+/g, '-').replace(/-$/, '')); break; }
    }
  }
  return found[0] || '';
}

/* ---------- 人名 ---------- */
const ONE = '森林原東西南北関堀辻谷岡菅畑峰峯沢澤浜濱島嶋堤星秦泉轟椎柳榊桂楠槇杉柏榎栗桑梶橘菊萩葛蔦蓮藤宮城丘坂阪窪湊港滝瀧岸磯潮梁劉李金朴鄭崔張王陳黄何呉周許郭馬乾巽境堺鎌鏡鈴錦旭奥表仲伴番平牧的角隅住隈熊鹿鶴鷲鴨雁鳳龍辰寅卯申圷塙塚壇多向';
const THREE = ['佐々木', '長谷川', '五十嵐', '久保田', '大久保', '小野寺', '宇佐美', '長谷部', '小笠原', '日比野', '佐久間', '波多野', '曽我部', '長谷寺', '阿久津', '安孫子', '我孫子', '伊集院', '宇都宮', '海老原', '海老名', '大河内', '大和田', '小田切', '小野田', '加賀美', '木之下', '小早川', '五味川', '西園寺', '佐伯部', '志村坂', '曾我部', '竹之内', '田名部', '千代田', '十文字', '東海林', '仁志田', '野々村', '野々山', '橋爪田', '八重樫', '長曽我', '御手洗', '三田村', '武者小', '茂手木', '矢田部', '与謝野', '和久田', '渡良瀬', '二階堂', '勅使河', '河原林', '大須賀', '多和田', '宇野木', '久保寺', '南雲堂', '小松原', '石牟礼', '伊佐山', '井之上', '木ノ下', '井ノ口', '一ノ瀬', '一之瀬', '三ツ矢', '四方田', '保苅田', '入不二', '工藤庸', '亀井戸', '吉良上', '天沢退', '宇多川', '喜多川', '喜多村', '久世川', '神代沢'];
const PARTICLE = /^(de|du|des|la|le|van|von|der|den|di|da|del|d')$/i;

// 返り値 { lastName, firstName, guessed }。guessed は姓名の切れ目が推定であること
export function splitName(raw) {
  let s = raw.replace(/[(（［\[].*$/, '').replace(/^[©@⑥○◎\s:：・_.\-ー—―|"”。、]+/, '').replace(/[\s。、.,:_|]+$/, '').trim();
  s = s.replace(/(編著|共著|監修|監訳|編訳|共訳|[著訳編])$/, '').trim();
  if (!s) return null;
  if (!CJK.test(s)) return westernName(s);
  if (/^[ァ-ヺー・=＝\s.A-ZＡ-Ｚ]+$/.test(s)) { // カタカナの人名
    const p = s.replace(/\s+/g, '・').split('・').filter(Boolean);
    if (p.length < 2) return { name: p[0] || s };
    return { lastName: p.at(-1), firstName: p.slice(0, -1).join('・'), guessed: false };
  }
  const tok = s.split(/\s+/);
  if (tok.length === 2) return { lastName: tok[0], firstName: tok[1], guessed: false };
  s = tok.join('');
  const n = [...s].length;
  if (n === 1 || n > 8) return { name: s };
  const three = THREE.find((x) => s.startsWith(x) && n > 3);
  let k;
  const kana = s.search(/[ぁ-ゖァ-ヺ]/);
  if (three) k = 3;
  else if (kana > 0 && !/[ノツケヶ之]/.test(s[kana]) && !/^.[ぁ-ん].[一-鿿]/.test(s)) k = kana;
  else if (n === 2) k = 1;
  else if (n === 3) k = ONE.includes(s[0]) ? 1 : 2;
  else if (n === 4 && ONE.includes(s[0]) && s.endsWith('子')) k = 1; // 林芙美子
  else k = 2;
  // 四字の名はほぼ二字ずつ。三字と五字以上は切れ目が割れるので推定の印をつける
  return { lastName: s.slice(0, k), firstName: s.slice(k), guessed: !(kana > 0 || (n === 4 && k === 2) || (three && n > 3)) };
}
const cap = (w) => w.split('-').map((x) => (x.length > 1 && x === x.toUpperCase() ? x[0] + x.slice(1).toLowerCase() : x)).join('-');
export function westernName(s) {
  s = s.replace(/[.,;]+$/, '').trim();
  if (s.includes(',')) { const [l, f] = s.split(','); return { lastName: l.trim(), firstName: f.trim(), guessed: false }; }
  const caps = s === s.toUpperCase();
  const w = s.split(/\s+/).map((x) => (caps && PARTICLE.test(x) ? x.toLowerCase() : cap(x)));
  if (w.length < 2) return { name: w[0] };
  return { lastName: w.at(-1), firstName: w.slice(0, -1).join(' '), guessed: false };
}
function splitPeople(v) {
  v = v.replace(/[(（［\[][^)）］\]]*[)）］\]]?/g, ' ').replace(/[<>|_~]/g, ' ').replace(/\s+/g, ' ').trim();
  const out = [];
  for (const part of v.split(/[、,，／\/&＆]|(?:ほか|他)$/)) {
    const bits = part.split('・').map((x) => x.trim()).filter(Boolean);
    const kata = (x) => /^[ァ-ヺーA-Z.=＝\s]+$/.test(x);
    if (bits.length > 1 && bits.every((b) => !kata(b) && b.length > 1)) out.push(...bits);
    else if (part.trim()) out.push(part.trim());
  }
  return out.filter((x) => x.replace(/[\s\p{P}\p{S}]/gu, '').length > 1);
}

/* ---------- 和書 ---------- */
const loose = (w) => [...w].join('\\s*');
const L = (...ws) => new RegExp(`^[^\\p{L}\\p{N}]*(?:.\\s?)?(?:${ws.map(loose).join('|')})`, 'u');
const LABELS = [
  ['skip', L('発行者', '発行人', '印刷者', '印刷所', '印刷', '製本所', '製本', '装幀', '装丁', '装釘', '装画', '装本', '組版', '校正', '編集人', '編集部', '制作部', '制作', '営業部', '書籍販売部', '販売部', '業務部', '電話', '振替', '定価', 'デザイン', 'カバー', '編集協力', '本文組版', '検印', 'Printed')],
  ['translator', L('監訳者', '編訳者', '共訳者', '翻訳者', '訳者', '訳')],
  ['editor', L('編著者', '編集者', '編纂者', '編者', '監修者', '監修', '責任編集', '編集')],
  ['author', L('著作者', '著者代表', '著者', '作者', '原著者', '著')],
  ['publisher', L('発行所', '発行元', '発兌', '発行')],
  ['seller', L('発売所', '発売元', '発売')],
];
const ADDRESS = /〒|\d{3}\s*-\s*\d{4}|[都道府県].{1,6}[市区郡]|電\s*話|振\s*替|FAX|TEL|https?:|www\.|E-?mail/i;
const BOILER = /禁じ|著作権|複写|複製|無断|乱丁|落丁|定価|お取|取替|許諾|電子|スキャン|代行業者|Printed|ISBN|JASRAC|JCOPY|検印|廃止|表示して|バーコード|ホームページ|https?:|www\.|@/i;
const BIO = /年.{0,8}(生ま?れ|うまれ)|専門は|専攻|大学.{0,12}(卒|教授|助教|講師|修了|課程)|教授|著書|訳書|[。]/;
const ERA = { 明治: 1867, 大正: 1911, 昭和: 1925, 平成: 1988, 令和: 2018 };
const KAN = { 〇: 0, '○': 0, 零: 0, 元: 1, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function kanNum(s) {
  if (/^\d+$/.test(s)) return +s;
  if (s.includes('十')) { const [a, b] = s.split('十'); return (a ? KAN[a] ?? 1 : 1) * 10 + (b ? KAN[b] ?? 0 : 0); }
  return +[...s].map((c) => KAN[c] ?? c).join('');
}
export function yearOf(t) {
  t = t.normalize('NFKC').replace(/\s+/g, '');
  let m = t.match(/((?:1[89]|20)\d\d)年/) || t.match(/([一二][〇○九八][〇○一二三四五六七八九]{2})年/);
  if (m) return kanNum(m[1]);
  m = t.match(/(明治|大正|昭和|平成|令和)([元\d一二三四五六七八九十]{1,4})年/);
  if (m) return ERA[m[1]] + kanNum(m[2]);
  m = t.match(/.和([元\d一二三四五六七八九十]{1,4})年/); // 「昭」の読み違い
  if (m) { const n = kanNum(m[1]); if (n > 9 && n < 65) return 1925 + n; }
  return 0;
}
const COMPANY = /(株式会社|有限会社|合同会社|合資会社|\(株\)|㈱|（株）|一般財団法人|公益財団法人|財団法人|一般社団法人|社団法人|学校法人)/g;
const spaced = (s) => { const t = s.split(/\s+/); return t.length > 2 && t.every((x) => [...x].length <= 2) ? t.join('') : s; };
function cleanPublisher(v) {
  v = v.replace(/^[\s_。、.:：・"”©@|\-ー]+/, '');
  const cut = v.search(/〒|\d{3}\s*-?\s*\d{4}|(東京都|北海道|京都[府市]|大阪[府市]|[^\s]{2,3}県)|電\s*話|\(代|振\s*替/);
  if (cut >= 0) v = v.slice(0, cut);
  v = v.replace(COMPANY, ' ').replace(/(代表者?|発行者).*$/, '').replace(/[\s。、.,:_|]+$/, '').trim();
  return spaced(v).replace(/([^\sA-Za-z]) (?=[^\sA-Za-z])/g, '$1');
}
const PUBLISHERISH = /(書店|書房|書院|書林|書肆\S*|出版社?|出版会|出版局|出版部|新社|[^会支]社|新聞社|館|堂|閣|舎|文庫|選書)$/;
const PLACES = ['東京', '京都', '大阪', '名古屋', '神戸', '横浜', '札幌', '仙台', '福岡', '広島', '奈良', '岡山', '金沢', '千葉', '埼玉'];
const YOMI = /^[(（]?[ぁ-ゖー・\s]+[)）]?.{0,2}$/;

export function parseJapanese(lines, vertical = false) {
  const f = { title: '', creators: [], publisher: '', date: '', place: '', edition: '', series: '', seriesNumber: '', ISBN: '', language: 'ja' };
  const conf = {};
  const all = lines.map((l) => l.text).join('\n');
  f.ISBN = findIsbn(all);

  const tagged = lines.map((l) => {
    const t = l.text.normalize('NFKC');
    for (const [kind, re] of LABELS) {
      const m = t.match(re);
      if (!m) continue;
      const value = t.slice(m[0].length);
      // 「著者紹介」「訳者あとがき」などは見出しであって担当の表示ではない
      if (/^(紹介|略歴|あとがき|について|名|プロフィール)/.test(value.trim())) return { ...l, kind: 'skip', value };
      if ((kind === 'author' || kind === 'translator') && m[0].replace(/\s/g, '').length === 1 && !/^[\s:：©@]/.test(value)) continue;
      return { ...l, kind, value };
    }
    return { ...l, kind: '', value: t };
  });

  // 担当者
  const add = (type, text, c) => {
    for (const p of splitPeople(text)) {
      const n = splitName(p);
      const full = n && (n.name || n.lastName + n.firstName);
      if (!n || /\d/.test(full) || [...full].length > 20 || f.creators.some((x) => x.full === full)) continue;
      f.creators.push({ creatorType: type, ...n, full });
      conf.creators = Math.min(conf.creators ?? 100, c);
    }
  };
  tagged.forEach((l, i) => {
    if (!['author', 'editor', 'translator'].includes(l.kind)) return;
    if (l.value.trim()) add(l.kind, l.value, l.conf);
    // 二人目以降が次の行に名前だけで続く形
    for (let k = i + 1; k < tagged.length; k++) {
      const n = tagged[k], v = n.value.trim();
      const from = vertical ? 'y0' : 'x0';
      if (n.box[from] < l.box[from] + l.size * 1.5 || /^\S \S /.test(v)) break; // 字下げされていない行は別の項目
      if (n.kind || n.size < l.size * 0.75 || YOMI.test(v) || !/^[©@]?[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー・\s]{3,14}$/u.test(v) || PUBLISHERISH.test(v) || yearOf(v)) break;
      add(l.kind, v, n.conf);
    }
  });
  if (!f.creators.some((c) => c.creatorType !== 'translator')) {
    // 「著」の字だけ読み違えた行（「革 者 …」）と、「ベルクソン著」の形
    for (const l of tagged) {
      const m = !l.kind && l.value.match(/^\S\s?[者考]\s*[©@\s]\s*(.+)$/);
      if (m) { add('author', m[1], l.conf); l.kind = 'author'; }
    }
    for (const l of tagged) {
      if (l.kind || BIO.test(l.text) || l.text.length > 40) continue;
      for (const m of l.value.matchAll(/([^\s]{2,16}(?: [^\s]{1,6})?)\s?(編著|共著|監修|監訳|編訳|共訳|著|訳|編)(?=\s|$)/g)) {
        add(/訳/.test(m[2]) ? 'translator' : /編|監修/.test(m[2]) ? 'editor' : 'author', m[1], l.conf);
        l.kind = 'credit';
      }
    }
    f.creators.sort((a, b) => (a.creatorType === 'translator') - (b.creatorType === 'translator'));
  }

  // 発行年。改版があればその版の第1刷、なければいちばん古い年
  const dates = tagged.map((l) => ({ l, y: yearOf(l.text) })).filter((d) => d.y && !BIO.test(d.l.text) && /月|刷|版|発行/.test(d.l.text));
  dates.forEach((d) => { d.l.kind = 'date'; });
  const ED = /(第\s*[2-9二三四五六七八九十]+\s*版|改訂\s*新?版|増補\s*(?:改訂|新)?版|新装\s*版|新\s*版|決定版|復刻版)/;
  const reprint = (t) => { const m = t.normalize('NFKC').replace(/\s/g, '').match(/第?([\d一二三四五六七八九十]+)[刷届]/); return m ? kanNum(m[1]) > 1 : false; };
  const ed = dates.filter((d) => ED.test(d.l.text) && !reprint(d.l.text)).at(-1);
  if (ed) { f.date = String(ed.y); f.edition = ed.l.text.match(ED)[1].replace(/\s/g, ''); conf.date = ed.l.conf; }
  else if (dates.length) { const d = dates.reduce((a, b) => (b.y < a.y ? b : a)); f.date = String(d.y); conf.date = d.l.conf; }
  else {
    const m = all.match(/(?:[©ⓒ@]|Printed).{0,40}?((?:19|20)\d\d)|((?:19|20)\d\d)\s*Printed/);
    if (m) { f.date = m[1] || m[2]; conf.date = 60; }
  }

  // 発行所
  for (const kind of ['publisher', 'seller']) {
    if (f.publisher) break;
    tagged.forEach((l, i) => {
      if (f.publisher || l.kind !== kind) return;
      for (let k = i; k < Math.min(i + 5, tagged.length); k++) {
        const n = tagged[k];
        if (k > i && n.kind) break;
        const p = cleanPublisher(n.value);
        if (p.length > 1 && !/^\d/.test(p) && (k === i || PUBLISHERISH.test(p) || COMPANY.test(n.value))) { f.publisher = p; conf.publisher = n.conf; n.kind ||= 'publisher'; break; }
        COMPANY.lastIndex = 0;
      }
    });
  }
  if (!f.publisher) {
    const l = tagged.find((x) => !x.kind && !BOILER.test(x.text) && x.text.length < 24 && (x.text.match(COMPANY) || /(書店|書房|出版社?|出版会|新社|書院)$/.test(x.text)));
    if (l) { f.publisher = cleanPublisher(l.value); conf.publisher = l.conf; l.kind = 'publisher'; }
  }
  const addr = tagged.filter((l) => ADDRESS.test(l.text)).map((l) => l.text).join(' ').replace(/東京都/g, '東京 ').replace(/京都[府市]/g, '京都 ');
  f.place = PLACES.map((p) => [addr.indexOf(p), p]).filter((x) => x[0] >= 0).sort((a, b) => a[0] - b[0])[0]?.[1] || '';

  // 叢書
  for (const l of tagged) {
    if (BOILER.test(l.text) || BIO.test(l.text) || ADDRESS.test(l.text)) continue;
    const m = l.text.match(/([^\s「『(（]{2,14}(?:文庫|新書|選書|叢書|双書|全書|ライブラリー|ブックス|クセジュ))\s*([A-Z]?[\d\-]+)?/);
    if (m && !PUBLISHERISH.test(m[1].replace(/(文庫|選書)$/, ''))) { f.series = m[1]; f.seriesNumber = m[2] || ''; if (m[0].length > l.text.length * 0.6) l.kind = 'series'; break; }
  }

  // 書名。残った行のうち字が大きく、発行年の行のすぐ上にあるもの
  const names = new Set(f.creators.map((c) => c.full));
  const firstDate = tagged.findIndex((l) => l.kind === 'date');
  const compact = (t) => t.replace(/\s/g, '');
  const cand = tagged.map((l, i) => ({ l, i })).filter(({ l }) => !l.kind && compact(l.text).length >= 2 && !BOILER.test(l.text) && !BIO.test(l.text)
    && !ADDRESS.test(l.text) && !YOMI.test(l.text) && !/[刷版]\s*発行|\S年.{0,6}月|第.{1,4}[刷届吊]/.test(l.text) && cjkRatio(l.text) > 0.3
    && !names.has(compact(l.text).replace(/[(（].*$/, '')) && l.conf > 35);
  const body = tagged.filter((l) => l.kind).map((l) => l.size).sort((a, b) => a - b);
  const base = body[body.length >> 1] || 1;
  let top = null;
  for (const c of cand) {
    let s = c.l.size / base;
    if (firstDate >= 0 && c.i < firstDate) s *= 1 + 0.35 / (firstDate - c.i);
    if (compact(c.l.text).length < 4) s *= 0.8;
    if (!top || s > top.s) top = { ...c, s };
  }
  if (top) {
    let title = top.l.text, end = top.i;
    const near = (a, b) => b && !b.kind && cand.some((c) => c.l === b) && b.size > a.size * 0.5;
    const next = tagged[top.i + 1], prev = tagged[top.i - 1];
    if (near(top.l, next)) {
      const sub = next.text.replace(/^[\s\-ー一―—–~〜:：]+/, '').replace(/[\s\-ー―—–~〜]+$/, '');
      if (next.size > top.l.size * 0.85 && sub === next.text) title += next.text; // 二行にわたる書名
      else if (sub) title += ' : ' + sub;
      end = top.i + 1;
    } else if (near(top.l, prev) && prev.size > top.l.size * 0.85) title = prev.text + title;
    f.title = title.replace(/[\s_>|]+$/, '').replace(/^[\s_<|]+/, '');
    conf.title = Math.min(...tagged.slice(Math.min(top.i, end), end + 1).map((l) => l.conf));
  }
  return { fields: f, conf };
}

/* ---------- 洋書 ---------- */
const HOUSE = /\b(éditions?|editions?|press|presses|university|verlag|publish\w*|books|librairie|gallimard|seuil|minuit|flammarion|fayard|grasset|hachette|larousse|nathan|armand colin|p\.?u\.?f|corti|mercure de france|droz|champion|garnier|vrin|belin|payot|plon|julliard|stock|albin michel|l.harmattan|hermann|klincksieck|rodopi|brill|routledge|macmillan|penguin|suhrkamp|reclam|einaudi|denoël|verdier|bordas|slatkine|cnrs|actes sud|robert laffont|seghers|p\.o\.l|ophrys|honoré champion|peter lang|springer|de gruyter|the estate)(?![\p{L}])/iu;
const GENRE = /^(po[ée]sies?|po[èe]mes|romans?|essais?|r[ée]cits?|th[ée][âa]tre|nouvelles|novel|poems|essays|nrf|folio.*|points.*|pr[ée]face.*|traduit.*|traduction.*|translated.*|édition.*|collection.*|tome .*|(?:suivi|précédé) d.*)$/i;
const PERSON = /^(?:[\p{Lu}][\p{L}'’.\-]*|de|du|des|la|le|van|von|der|di|d['’]\p{Lu}[\p{L}\-]*)(?:\s+(?:[\p{Lu}][\p{L}'’.\-]*|de|du|des|la|le|van|von|der|di|d['’]\p{Lu}[\p{L}\-]*)){1,4}$/u;
const LANG = { 2: 'fr', 0: 'en', 1: 'en', 3: 'de', 4: 'ja', 84: 'es', 88: 'it' };
export function isbnGroup(isbn) {
  if (!isbn) return '';
  const d = to13(isbn).slice(3);
  return /^[0-57]/.test(d) ? d[0] : d.slice(0, 2);
}

// 標題紙の裏に刷られる文句。書影の中にあっても書名ではない
const IMPRINT = /ISBN|[©@]|copyright|d[ée]p[ôo]t l[ée]gal|imprim[ée]|printed in|all rights|tous droits|achev[ée]|\b\d{5}\b|https?:|www\./i;
export function parseWestern(lines, cover = []) {
  const f = { title: '', creators: [], publisher: '', date: '', place: '', edition: '', series: '', seriesNumber: '', ISBN: '', language: '' };
  const conf = {};
  const all = lines.map((l) => l.text).join('\n');
  f.ISBN = findIsbn(all);
  const person = (name, type = 'author') => { const n = westernName(name); const full = n.name || `${n.firstName} ${n.lastName}`; if (!f.creators.some((c) => c.full === full)) f.creators.push({ creatorType: type, ...n, full }); };

  let holder = '';
  for (const l of lines) {
    const m = l.text.match(/(?:[©@]|\(c\)|copyright)\s*(?:©\s*)?(.+)$/i);
    if (!m) continue;
    const years = m[1].match(/\b(?:1[89]|20)\d\d\b/g) || [];
    const who = m[1].replace(/\b(?:1[89]|20)\d\d\b/g, '').replace(/\b(by|pour .*)\b/gi, '').replace(/^[\s,.:;]+|[\s,.:;–-]+$/g, '');
    if (HOUSE.test(who)) {
      const [pub, ...rest] = who.split(',').map((x) => x.trim());
      if (!f.publisher) { f.publisher = pub; conf.publisher = l.conf; if (rest[0] && PERSON.test(rest[0] + ' X')) f.place = rest[0]; }
      if (years.length) { f.date = /renouvel/i.test(m[1]) ? years[0] : years.at(-1); conf.date = l.conf; }
    } else if (PERSON.test(who)) holder ||= who;
    if (!f.date && years.length) { f.date = years.at(-1); conf.date = l.conf; }
  }
  const pubBy = all.match(/(?:published (?:by|in \d{4} by)|publié par)\s+([^,\n]+?)(?:,\s*([\p{Lu}][\p{L} ]+))?(?=[,\n\-–]|$)/iu);
  if (pubBy && !f.publisher) { f.publisher = pubBy[1].trim(); f.place = (pubBy[2] || '').trim(); conf.publisher = 85; }
  if (!f.publisher) {
    const l = lines.find((x) => HOUSE.test(x.text) && x.text.length < 50 && !/data|catalog/i.test(x.text));
    if (l) { f.publisher = l.text.replace(/[,.]?\s*(?:1[89]|20)\d\d.*$/, '').replace(/[,.]$/, ''); conf.publisher = l.conf; }
  }
  const depot = all.match(/D[ée]p[ôo]t l[ée]gal.{0,40}?((?:19|20)\d\d)/i) || all.match(/achev[ée] d.imprimer.{0,60}?((?:19|20)\d\d)/is) || all.match(/(?:first published|this edition|published).{0,20}?((?:19|20)\d\d)/i);
  if (!f.date && depot) { f.date = depot[1]; conf.date = 80; }
  if (!f.place) f.place = (all.match(/\b(?:F-)?\d{5}\s+([\p{Lu}][\p{L}\-]+(?: [\p{Lu}][\p{L}\-]+)?)/u) || [])[1]?.replace(/\s+Cedex.*/i, '') || '';

  // 図書館の目録記載（CIP）があれば、書名と著者はそこから取る
  const cip = lines.findIndex((l) => /catalog(u)?ing.in.publication|CIP/i.test(l.text));
  if (cip >= 0) {
    for (let i = cip + 1; i < Math.min(lines.length, cip + 8); i++) {
      const m = lines[i].text.match(/^(.{4,}?)\s+\/\s+(.+?)\.?$/);
      if (m) {
        f.title = m[1].replace(/\s*:\s*/, ' : '); conf.title = lines[i].conf;
        for (const p of m[2].split(/\s*;\s*/)[0].replace(/^(by|edited by)\s+/i, '').split(/,\s*|\s+and\s+|\s+et\s+/)) if (PERSON.test(p)) person(p, /edited by/i.test(m[2]) ? 'editor' : 'author');
        break;
      }
    }
    const s = all.match(/\(([^()\n]{3,60}?)\s*;\s*(?:no|vol|v|bd)?\.?\s*(\d+)\)/i);
    if (s) { f.series = s[1].trim(); f.seriesNumber = s[2]; }
  }
  if (holder && !f.creators.length) person(holder);

  // 表紙。いちばん大きな字が書名、人名の形をした行が著者
  if (cover.length && (!f.title || !f.creators.length)) {
    const same = (a, b) => a.toLowerCase().replace(/v/g, 'u').replace(/[^\p{L}]/gu, '') === b.toLowerCase().replace(/v/g, 'u').replace(/[^\p{L}]/gu, '');
    const rows = cover.filter((l) => l.conf > 50 && l.text.replace(/[^\p{L}]/gu, '').length > 2 && !GENRE.test(l.text) && !IMPRINT.test(l.text) && !(f.publisher && same(l.text, f.publisher)));
    const isAuthor = (t) => f.creators.some((c) => same(t, c.full));
    const isHouse = (t) => HOUSE.test(t.replace(/V(?=[RCS])/g, 'U'));
    const free = rows.filter((l) => !isAuthor(l.text) && !isHouse(l.text));
    if (!f.creators.length) {
      const big = Math.max(0, ...free.map((l) => l.size));
      const who = free.find((l) => PERSON.test(l.text) && l.size < big * 0.95);
      if (who) { person(who.text); conf.creators = who.conf; free.splice(free.indexOf(who), 1); }
    }
    if (!f.title && free.length) {
      const top = free.reduce((a, b) => (b.size > a.size ? b : a));
      let i = free.indexOf(top), j = i;
      while (free[i - 1]?.size > top.size * 0.8) i--;
      while (free[j + 1]?.size > top.size * 0.8) j++;
      f.title = free.slice(i, j + 1).map((l) => l.text).join(' ');
      conf.title = Math.min(70, ...free.slice(i, j + 1).map((l) => l.conf)); // 表紙からの推定なので控えめに
      const sub = free[j + 1];
      if (sub && sub.size > top.size * 0.45 && !PERSON.test(sub.text)) f.title += ' : ' + sub.text;
    }
    if (!f.publisher) { const l = rows.find((x) => isHouse(x.text)); if (l) { f.publisher = cap(l.text); conf.publisher = l.conf; } }
  }
  f.language = LANG[isbnGroup(f.ISBN)] || (/all rights reserved|published by|printed in|library of congress/i.test(all) ? 'en' : /d[ée]p[ôo]t l[ée]gal|imprim[ée] en|achev[ée]|[ée]ditions|tous droits/i.test(all) ? 'fr' : '');
  if (f.language === 'ja') f.language = '';
  return { fields: f, conf };
}

/* ---------- まとめ ---------- */
// 和書の表紙は、奥付で書名が取れなかったときだけ使う
function titleFromJapaneseCover(cover, f) {
  const names = f.creators.map((c) => c.full);
  const rows = cover.filter((l) => l.conf > 50 && cjkRatio(l.text) > 0.4 && l.text.replace(/\s/g, '').length > 1 && !names.includes(l.text.replace(/\s/g, '').replace(/(著|訳|編)$/, '')) && !(f.publisher && l.text.includes(f.publisher)));
  return rows.length ? rows.reduce((a, b) => (b.size > a.size ? b : a)) : null;
}

export function parseBook(lines, cover = [], vertical = false) {
  const ja = cjkRatio(lines.map((l) => l.text).join('')) > 0.3;
  const r = ja ? parseJapanese(lines, vertical) : parseWestern(lines, cover);
  const { fields: f, conf } = r;
  if (ja && !f.title && cover.length) {
    const t = titleFromJapaneseCover(cover, f);
    if (t) { f.title = t.text; conf.title = Math.min(60, t.conf); }
  }
  return { ...r, ja, doubts: doubts(f, conf) };
}
// 奥付のない本。書影の文字だけで読み、書名は必ず確かめてもらう
export function parseCover(lines, vertical = false) {
  const ja = cjkRatio(lines.map((l) => l.text).join('')) > 0.3;
  const r = ja ? parseJapanese(lines, vertical) : parseWestern(lines, lines);
  if (r.fields.title) r.conf.title = Math.min(60, r.conf.title ?? 60);
  return { ...r, ja, doubts: doubts(r.fields, r.conf) };
}
export function doubts(f, conf = {}) {
  const d = {};
  if (!f.title) d.title = '書名が読めませんでした'; else if ((conf.title ?? 100) < 72) d.title = '書名の読み取りに自信がありません';
  if (!f.creators.length) d.creators = '著者が読めませんでした'; else if ((conf.creators ?? 100) < 60) d.creators = '著者の読み取りに自信がありません';
  else if (f.creators.some((c) => c.guessed)) d.names = '姓と名の切れ目は推定です';
  if (!f.date) d.date = '発行年が読めませんでした';
  if (!f.publisher) d.publisher = '発行所が読めませんでした'; else if ((conf.publisher ?? 100) < 60) d.publisher = '発行所の読み取りに自信がありません';
  if (!f.ISBN) d.ISBN = 'ISBN がありません';
  return d;
}
export const languageOf = (isbn) => (isbn && LANG[isbnGroup(isbn)]) || '';
