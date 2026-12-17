// パーサのテスト。node test/run.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { parseBook, parseCover, findIsbn, typedIsbn, isbnOk, to13, to10, yearOf, splitName } from '../js/parse.js';
import { kindOf, group } from '../js/sort.js';
import { toRis } from '../js/ris.js';
import { merge, alike, bdPeople } from '../js/catalog.js';

const load = (n) => JSON.parse(fs.readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url)));
const read = (n, cover) => { const p = load(n); return parseBook(p.lines, cover ? load(cover).lines : [], p.vertical); };
const people = (f) => f.creators.map((c) => `${c.creatorType}:${c.name || `${c.lastName}|${c.firstName}`}`).join(' ');

const cases = [
  ['a_honyaku', null, 'フランス革命の文化的起源', 'author:シャルチエ|ロジェ translator:松浦|義弘', '岩波書店', '1994', '9784000036375'],
  ['c_hakusui', null, '精選問題 フランス文法力だめし', 'author:鳥居|くらら', '白水社', '2003', '9784560003978'],
  ['d_hen', null, '詩とリズムの理論 : 韻律をめぐる十二章', 'editor:山田|太郎 editor:佐藤|花子 translator:鈴木|一郎', '水声社', '2018', '9784801003651'],
  ['b_tate', null, 'やさしいフランス詩法', 'author:杉山|正樹', '白水社', '1981', ''],
  ['e_fr_page', 'e_fr_cover', 'Quelle est la nuit parmi les nuits', 'author:Khoury-Ghata|Vénus', 'Mercure de France', '2004', '9782715225060'],
  ['f_en_page', null, 'Rhythm, illusion and the poetic idea : Baudelaire, Rimbaud, Mallarmé', 'author:Evans|David', 'Editions Rodopi B.V.', '2004', '9789042019430'],
];
for (const [n, cover, title, who, publisher, date, isbn] of cases) {
  const { fields: f } = read(n, cover);
  assert.equal(f.title, title, n);
  assert.equal(people(f), who, n);
  assert.equal(f.publisher, publisher, n);
  assert.equal(f.date, date, n);
  assert.equal(f.ISBN ? to13(f.ISBN) : '', isbn, n);
}

// openBD の人名と役割
const bd = (...l) => bdPeople(l.map(([n, r]) => ({ PersonName: { content: n }, ContributorRole: r ? [r] : [] })));
assert.equal(people(bd(['Ｂｅｒｇｓｏｎ，Ｈｅｎｒｉ　Ｌｏｕｉｓ'], ['真方／敬道'])), 'author:Bergson|Henri Louis translator:真方|敬道');
assert.equal(people(bd(['Ｃ・ライト・ミルズ', 'A01'], ['伊奈 正人', 'B06'])), 'author:ミルズ|C・ライト translator:伊奈|正人');
assert.equal(people(bd(['阿部, 幸大, 1987-'])), 'author:阿部|幸大');
assert.ok(bd(['Marty, Éric, 1955-'], ['森井, 良, 1984-']).guessedRoles && !bd(['小沼 純一', 'A01']).guessedRoles);
assert.equal(to10('9782070360024'), '2070360024');
assert.equal(to10('978-4-00-003637-5'), '4000036378');

// 種類の見分けと、本ごとのまとめ
for (const n of ['a_honyaku', 'c_hakusui', 'd_hen', 'b_tate', 'e_fr_page', 'f_en_page', 'g_bunko']) assert.equal(kindOf(load(n).lines), 'page', n);
assert.equal(kindOf(load('e_fr_cover').lines), 'cover');
assert.equal(kindOf([]), 'cover');
const pic = (id, kind, n, code = '') => ({ id, kind, code, lines: n ? load(n).lines : [] });
const split = (...l) => group(l).map((g) => g.map((p) => p.id).join('')).join(' ');
const art = (id) => pic(id, 'cover', ''); // 字の読めない書影
const A = pic('a', 'page', 'a_honyaku'), C = pic('c', 'page', 'c_hakusui'), F = pic('f', 'page', 'e_fr_page'), T = pic('t', 'page', 'b_tate');
assert.equal(split(art('1'), A, art('2'), C, art('3'), F), '1a 2c 3f'); // 書影から撮る
assert.equal(split(A, pic('x', 'code', '', '9784000036375'), C, pic('y', 'code', '', '9784560003978')), 'ax cy'); // 書影なし
assert.equal(split(T, pic('v', 'cover', 'e_fr_cover'), F), 't vf'); // 字の読めた書影が前の奥付と少しも重ならなければ、次の本
assert.equal(split(F, pic('v', 'cover', 'e_fr_cover'), T), 'fv t'); // 奥付が先でも、文字が重なれば同じ本
assert.equal(split(art('1'), A, pic('x', 'code', '', '9784560003978'), C), '1a xc'); // ISBN が違えば次の本
assert.equal(split(art('1'), pic('x', 'code', '', '9784000036375'), A, { ...A, id: 'b' }), '1xab'); // 撮り直した奥付
const V = { id: 'v', kind: 'cover', lines: [{ text: 'フランス革命の文化的起源' }, { text: 'ロジェ・シャルチエ 松浦義弘訳' }, { text: '岩波書店' }] };
assert.equal(split(V, art('1'), A, C), 'va 1c'); // 離れた写真も、文字が重なれば集める
const raw = (id, kind) => ({ id, kind, code: '', lines: [], todo: true }); // 下見だけの写真
assert.equal(split(raw('1', 'page'), raw('2', 'page'), pic('x', 'code', '', '9784000036375'), raw('3', 'cover'), pic('y', 'code', '', '9784560003978')), '12x 3y');
const X = pic('x', 'code', '', '9784000036375'), Y = pic('y', 'code', '', '9784560003978');
assert.equal(split(raw('1', 'cover'), X, raw('2', 'page'), Y), '1x 2y'); // 書影、バーコードの順
assert.equal(split(X, raw('1', 'cover'), Y, raw('2', 'cover')), 'x1 y2'); // バーコード、書影の順
assert.equal(split(raw('1', 'cover'), X, raw('2', 'page'), raw('3', 'cover'), Y), '1x2 3y');
assert.equal(split(T, C), 't c');
// かざして読んだ本の書影は、あいだに別の本があっても番号でその本に付く
assert.equal(split(X, Y, { ...raw('1', 'cover'), of: '9784000036375' }, { ...raw('2', 'cover'), of: '9784560003978' }), 'x1 y2'); // 同じ出版社でも、別の本の奥付は混ぜない
assert.equal(split(art('1'), A, art('2'), C, pic('x', 'code', '', '9784000036375')), '1ax 2c'); // ISBN が同じでも集める
assert.equal(split(art('1'), { ...A, join: 'new' }, { ...C, join: 'same' }), '1 ac'); // 人の決めた切れ目が勝つ

// 奥付のない本は書影だけで読み、自動では登録しない
const front = parseCover(load('e_fr_cover').lines);
assert.equal(front.fields.title, 'Quelle est la nuit parmi les nuits');
assert.equal(people(front.fields), 'author:Khoury-Ghata|Vénus');
assert.ok(front.doubts.title && front.doubts.date);
// 標題紙の裏を書影として撮っても、ISBN の行を書名にしない
const back = parseCover(load('e_fr_page').lines);
assert.ok(!/ISBN|Imprim/.test(back.fields.title) && back.doubts.title);
assert.equal(back.fields.date, '2004');
assert.ok(back.fields.ISBN);

assert.equal(isbnOk('4-00-003637-2'), false);
assert.equal(findIsbn('ISBN4-00-003637-2'), ''); // 検査数字の合わないものは採らない
assert.equal(findIsbn('ISBN 978-4-334-1O380-4 C0095'), '978-4-334-10380-4');
// 手で打った番号
for (const s of ['9784000036375', '978-4-00-003637-5', '９７８４０００ー０３６３７５', 'ISBN-13: 978-4-00-003637-5', 'ISBN978-4-00-003637-5 C0095 ¥1200E', '4-00-003637-8', 'ISBN-10: 4000036378']) assert.equal(typedIsbn(s).isbn, '9784000036375', s);
assert.equal(typedIsbn('080442957X').isbn, '9780804429573');
assert.equal(typedIsbn('080442957').isbn, '9780804429573'); // X を略したとき
assert.match(typedIsbn('2-903075-20-9').why, /合いません/);
assert.match(typedIsbn('9784000036376').why, /合いません/);
assert.match(typedIsbn('1920097030003').why, /978/);
assert.match(typedIsbn('400003637').why, /9桁/);
assert.match(typedIsbn('あ').why, /0桁/);
assert.equal(yearOf('昭和四十五年三月十日 初版発行'), 1970);
assert.equal(yearOf('令和元年五月一日'), 2019);
assert.equal(yearOf('則和五十六年四月十日'), 1981);
const name = (s) => { const n = splitName(s); return n.name || `${n.lastName}|${n.firstName}`; };
assert.equal(name('林芙美子'), '林|芙美子');
assert.equal(name('長谷川 誠'), '長谷川|誠');
assert.equal(name('佐々木健一'), '佐々木|健一');
assert.equal(name('鳥 居 く ら ら'), '鳥居|くらら');
assert.equal(name('J・M・グヴァール'), 'グヴァール|J・M');

// 目録と書名が食い違えば、書き換えずに知らせる
const rec = { title: '別の本', creators: [], publisher: 'X', date: '1999', source: 's' };
const base = { title: 'やさしいフランス詩法', creators: [], publisher: '白水社', date: '1981' };
assert.ok(merge(base, { creators: '' }, rec).doubts.title);
assert.equal(merge(base, {}, rec).fields.publisher, '白水社');
assert.ok(alike('まったく新じレいアカデミック・フイティングの教科書', 'まったく新しいアカデミック・ライティングの教科書') > 0.6);

// Zotero の「クリップボードからインポート」に渡す形
assert.equal(toRis({ title: '詩と\nリズム', creators: [{ creatorType: 'author', name: 'ベルクソン' }, { creatorType: 'translator', lastName: '河野', firstName: '与一' }, { creatorType: 'editor', lastName: '山田', firstName: '太郎' }], publisher: '岩波書店', date: '1953', ISBN: '' }, ['蔵書']),
  ['TY  - BOOK', 'TI  - 詩と リズム', 'AU  - ベルクソン', 'A4  - 河野, 与一', 'A3  - 山田, 太郎', 'PB  - 岩波書店', 'PY  - 1953', 'KW  - 蔵書', 'ER  - ', ''].join('\r\n'));
// 奥付に ISBN がなくバーコードだけのとき、目録の書名が合えば疑いが消え、違えば書名の疑いが残る
const named = (title) => ({ title, creators: [], publisher: '', date: '' });
const bt = { title: 'やさしいフランス詩法', creators: [{ lastName: '杉山' }], publisher: '白水社', date: '1981' };
assert.deepEqual(Object.keys(merge(bt, { match: 'x' }, named('やさしいフランス詩法')).doubts), []);
assert.deepEqual(Object.keys(merge(bt, { match: 'x' }, named('まったく新しいアカデミック・ライティングの教科書')).doubts), ['title']);

console.log('すべて通りました');
