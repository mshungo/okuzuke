// 文字認識の結果を、字の大きさつきの「行」の並びにする。
const C = '\\u3040-\\u30ff\\u3400-\\u9fff\\uf900-\\ufaff々〆ヶ';
export const CJK = new RegExp(`[${C}]`);
const median = (a) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0);

// カタカナ語の途中や中黒の前後に紛れこむ空白を詰める
export const tidy = (t) => t.replace(/(^|\s)_+|_+(?=\s|$)/g, ' ').replace(/\s+/g, ' ')
  .replace(/([ァ-ヺー]) (?=[ァ-ヺー])/g, '$1')
  .replace(/ ?([・、。」』）]) ?(?=\S)/g, (m, p) => (p === '。' ? '。' : p))
  .trim();

export function toLines(blocks, vertical = false) {
  const lines = [];
  for (const b of blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
    const text = tidy(l.text || '');
    if (!text) continue;
    const across = (x) => (vertical ? x.x1 - x.x0 : x.y1 - x.y0);
    const syms = (l.words || []).flatMap((w) => (w.symbols || []).map((s) => across(s.bbox)));
    lines.push({ text, size: Math.min(across(l.bbox), median(syms) || Infinity), conf: Math.round(l.confidence), box: l.bbox });
  }
  return lines;
}

export const plain = (lines) => lines.map((l) => l.text).join('\n');
export const cjkRatio = (text) => {
  const t = text.replace(/[\s\d\p{P}\p{S}]/gu, '');
  return t ? [...t].filter((c) => CJK.test(c)).length / t.length : 0;
};
