// Questions can hold maths written in LaTeX between dollar signs, like the
// spreadsheets and papers it's copied from:
//   inline   $\frac{1}{2}$   or  \( ... \)
//   display  $$\sum_{r=1}^{n} r$$  or  \[ ... \]   (on its own line)
//   \$       a plain dollar sign
// Prices are safe: "$5 and $10" stays text, because math can't start with a space
// or end right before a digit (the same rule Pandoc uses).

const BACKSLASH = '\\';

// Splits text into [{ text }] and [{ math, display }] pieces
export function splitMath(input) {
  const text = String(input ?? '');
  const parts = [];
  let buf = '';
  const flush = () => { if (buf) { parts.push({ text: buf }); buf = ''; } };
  const math = (src, display) => { flush(); parts.push({ math: src, display }); };
  // \[ ... \] and \( ... \)
  const bracketed = (i, open, close, display) => {
    if (!text.startsWith(BACKSLASH + open, i)) return -1;
    const end = text.indexOf(BACKSLASH + close, i + 2);
    if (end <= i + 2) return -1;
    math(text.slice(i + 2, end), display);
    return end + 2;
  };

  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === BACKSLASH && text[i + 1] === '$') { buf += '$'; i += 2; continue; }
    if (text.startsWith('$$', i)) {
      const end = text.indexOf('$$', i + 2);
      if (end > i + 2) { math(text.slice(i + 2, end), true); i = end + 2; continue; }
    }
    const afterDisplay = bracketed(i, '[', ']', true);
    if (afterDisplay !== -1) { i = afterDisplay; continue; }
    const afterInline = bracketed(i, '(', ')', false);
    if (afterInline !== -1) { i = afterInline; continue; }
    if (ch === '$' && text[i + 1] && !/\s/.test(text[i + 1])) {
      let end = -1;
      for (let j = i + 1; j < text.length; j++) {
        if (text[j] === '$' && text[j - 1] !== BACKSLASH && !/\s/.test(text[j - 1]) && !/\d/.test(text[j + 1] || '')) { end = j; break; }
      }
      if (end > i + 1) { math(text.slice(i + 1, end), false); i = end + 1; continue; }
    }
    buf += ch;
    i++;
  }
  flush();
  return parts;
}

export const hasMath = (text) => splitMath(text).some((p) => p.math !== undefined);
