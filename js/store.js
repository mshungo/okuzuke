// 撮った写真と読み取りの途中経過を、この端末の IndexedDB に置く
let db;
const open = () => (db ??= new Promise((ok, ng) => {
  const r = indexedDB.open('okuzuke', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('books', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => ng(r.error);
}));
const run = async (mode, f) => {
  const d = await open();
  return new Promise((ok, ng) => {
    const t = d.transaction('books', mode), q = f(t.objectStore('books'));
    t.oncomplete = () => ok(q.result);
    t.onerror = t.onabort = () => ng(t.error);
  });
};
export const all = () => run('readonly', (s) => s.getAll());
export const put = (b) => run('readwrite', (s) => s.put(b));
export const del = (id) => run('readwrite', (s) => s.delete(id));

const KEY = 'okuzuke.prefs';
export const prefs = { key: '', userID: 0, username: '', collection: '', tags: '', attach: 'cover', lookup: 'need', auto: true, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
export const save = (p) => { Object.assign(prefs, p); localStorage.setItem(KEY, JSON.stringify(prefs)); };
