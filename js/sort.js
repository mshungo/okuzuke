// 入れた写真を、種類（書影 cover・奥付 page・バーコード code）に見分け、本ごとにまとめる
import { cjkRatio } from './lines.js';
import { findIsbn, to13 } from './parse.js';

const textOf = (p) => (p.lines || []).map((l) => l.text).join('\n');

// 奥付や標題紙の裏にしか出てこない文句。ISBN と定価は裏表紙にもあるので数えない
const IMPRINT = [/発\s*[行売]\s*[所元]/, /発\s*行\s*[者人]/, /印\s*刷/, /製\s*本/, /[\d一二三四五六七八九十」]\s*刷|刷\s*発\s*行|初\s*版/, /[年月日]\s*発\s*行/, /落丁|乱丁|無断|複製|複写/, /printed in|imprim[ée]/i, /d[ée]p[ôo]t l[ée]gal/i, /[©ⓒ]|copyright|\(c\)/i, /all rights|tous droits/i, /achev[ée] d.imprimer/i, /catalog(u)?ing.in.publication|library of congress|british library/i, /(first )?published (by|in)|publié par/i];
export function kindOf(lines) {
  const t = lines.map((l) => l.text).join('\n').normalize('NFKC');
  const n = IMPRINT.filter((re) => re.test(t)).length;
  return n >= 2 || (n === 1 && /ISBN/i.test(t)) ? 'page' : 'cover';
}

// 読む前の見当。白い紙に小さな字が並んでいれば奥付、そうでなければ書影
export const guessKind = ({ count, em, colour }) => (count >= 20 && em < 0.022 && colour < 14 ? 'page' : 'cover');

// 短いほうの文字の並びが、長いほうにどれだけ出てくるか（0〜1）。短すぎるときは判断しない
export function overlap(a, b) {
  const n = cjkRatio(a) > 0.3 ? 2 : 4; // 欧文は二字の並びだと偶然に重なりやすい
  const grams = (s) => { const t = s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}\d]/gu, ''); return new Set(Array.from({ length: Math.max(0, t.length - n + 1) }, (_, i) => t.slice(i, i + n))); };
  let A = grams(a), B = grams(b);
  if (A.size > B.size) [A, B] = [B, A];
  if (A.size < 5) return null;
  let hit = 0;
  for (const g of A) if (B.has(g)) hit++;
  return hit / A.size;
}

// of は、かざして読んだ本に続けて撮った書影が持つ、その本の番号
const isbnOf = (p) => { const s = p.code || p.of || findIsbn(textOf(p)); return s ? to13(s) : ''; };

// 撮った順に見て、どの本の写真かを決める。join は人が決めた切れ目（new＝ここから別の本、same＝前と同じ本）
export function group(photos) {
  const books = [];
  for (const [i, p] of photos.entries()) {
    const g = books.at(-1), next = photos[i + 1];
    if (p.join) { if (g && p.join === 'same') g.push(p); else books.push([p]); continue; }
    const isbn = isbnOf(p);
    const near = [...books].reverse(); // 近い本から順に当たる
    const home = (isbn && near.find((b) => b.some((q) => isbnOf(q) === isbn))) // 離れて撮っても、ISBN が同じなら同じ本
      || near.find((b) => !differs(p, b) && alike(p, b)) // 文字がよく重なる本
      || (g && !leads(p, next, g) && follows(p, g, books) && g);
    if (home) home.push(p); else books.push([p]);
  }
  return books;
}
// 奥付どうしは決まり文句や出版社名だけでも四割ほど重なるので、撮り直しと言えるほど似ているときだけ同じ本とする
const alike = (p, g) => g.some((q) => overlap(textOf(p), textOf(q)) > (p.kind === q.kind ? 0.6 : 0.35));
const differs = (p, g) => { const mine = isbnOf(p), theirs = g.map(isbnOf).filter(Boolean); return !!mine && theirs.length > 0 && !theirs.includes(mine); };
// 「書影、バーコード、書影、バーコード」と撮っているとき、次のバーコードのすぐ前の、まだ読んでいない写真は次の本のもの
const leads = (p, next, g) => p.todo && next?.code && g[0].kind !== 'code' && g.some((q) => q.code) && !g.some((q) => isbnOf(q) === isbnOf(next));
// 手がかりがないときは、撮った順で決める
function follows(p, g, books) {
  if (differs(p, g)) return false;
  const has = (k) => g.some((q) => q.kind === k);
  // まだ字を読んでいない「奥付」が二枚続いたら、一枚目は白っぽい書影かもしれないので、ひとまず一緒にしておく
  if (p.todo && p.kind === 'page' && g.length === 1 && g[0].kind === 'page' && g[0].todo) return true;
  if (has(p.kind)) return false; // 同じ種類がもう一枚で、文字も似ていなければ次の本
  // 奥付やバーコードのあとの書影。いつも書影から撮っているなら次の本、そうでなければ同じ本
  if (p.kind === 'cover' && g.some((q) => q.kind === 'page' && (overlap(textOf(p), textOf(q)) ?? 1) < 0.05)) return false;
  if (p.kind === 'cover') return !books.slice(0, -1).some((b) => b[0].kind === 'cover');
  return true;
}
