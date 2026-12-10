import { markScripts, finishMath } from './pdfMath.js';

// Turning the words inside a box drawn on a PDF page into a question.
// Pure functions, so they can be checked without a PDF.

// pdf.js text items -> plain text, for the items whose centre lies inside `box`.
// Each item carries its position on the page, already in 0..1 page fractions:
// { str, x, y (top), w, h }. Words on the same line join with spaces; lines with \n.
export function textInBox(items, box) {
  const inside = items.filter((it) => {
    if (!it.str.trim()) return false;
    const cx = it.x + it.w / 2;
    const cy = it.y + it.h / 2;
    return cx >= box.x && cx <= box.x + box.w && cy >= box.y && cy <= box.y + box.h;
  });

  return groupLines(inside).map((l) => l.text).join('\n');
}

// Text items -> lines, top to bottom: { items, text, x, y, right, bottom }
export function groupLines(items) {
  // Group into lines: an item joins a line when they overlap by half the smaller
  // height, so raised or lowered characters (x², v₀) stay on their line
  const lines = [];
  for (const it of [...items].sort((a, b) => a.y - b.y)) {
    const line = lines.find((l) => {
      const overlap = Math.min(l.bottom, it.y + it.h) - Math.max(l.top, it.y);
      return overlap > 0.5 * Math.min(l.bottom - l.top, it.h);
    });
    if (line) {
      line.items.push(it);
      line.top = Math.min(line.top, it.y);
      line.bottom = Math.max(line.bottom, it.y + it.h);
    } else {
      lines.push({ items: [it], top: it.y, bottom: it.y + it.h });
    }
  }

  return lines
    .sort((a, b) => a.top - b.top)
    .map((line) => {
      const words = markScripts(line.items.sort((a, b) => a.x - b.x));
      let text = '';
      let right = null;
      for (const w of words) {
        // A gap wider than a quarter of the text height is a space
        const gap = right === null ? 0 : w.x - right;
        if (text && gap > 0.25 * w.h && !/\s$/.test(text) && !/^\s/.test(w.str)) text += ' ';
        text += w.str;
        right = Math.max(right ?? 0, w.x + w.w);
      }
      return { items: words, text: finishMath(text.replace(/\s+/g, ' ').trim()), x: words[0].x, y: line.top, right, bottom: line.bottom };
    })
    .filter((l) => l.text);
}

// Option labels as exam papers print them: (A) A) A. [A] and the same with a-f or 1-6
const LABEL_SETS = [
  ['A', 'B', 'C', 'D', 'E', 'F'],
  ['a', 'b', 'c', 'd', 'e', 'f'],
  ['1', '2', '3', '4', '5', '6'],
];
const WRAPS = [
  (l) => `\\(${l}\\)`,
  (l) => `\\[${l}\\]`,
  (l) => `${l}\\)`,
  (l) => `${l}\\.`,
];

// Where each option label sits, for one style, in order: A then B then C...
function findLabels(text, labels, wrap) {
  const found = [];
  let from = 0;
  for (const label of labels) {
    // A label starts the text or follows a space; dotted ones also need a space after,
    // so "A.B" or "3.5" isn't read as a label
    const re = new RegExp(`(^|\\s)${wrap(label)}${wrap === WRAPS[3] ? '(?=\\s)' : ''}`, 'g');
    re.lastIndex = from;
    const m = re.exec(text);
    if (!m) break;
    const start = m.index + m[1].length;
    found.push({ start, end: start + m[0].length - m[1].length });
    from = start + 1;
  }
  return found;
}

const QUESTION_NUMBER = /^\s*(?:(?:Q(?:uestion)?\s*\.?\s*)?\d{1,3}\s*[.):](?!\d)\s*|Q(?:uestion)?\s*\.?\s*\d{1,3}\s+)/i;
const ANSWER = /\s*\b(?:Ans(?:wer)?|Correct(?:\s+answer)?|Key)\s*[:.\-–]?\s*\(?([A-Fa-f1-6])\)?\s*\.?\s*$/i;

// Labels named inside a sentence ("particles (A) and (B), are given by…") aren't options:
// an option doesn't run on with a comma, and a pair of options isn't a paragraph long
const midSentence = (text, found) => found.some((f, i) => {
  const body = text.slice(f.end, found[i + 1]?.start ?? text.length).trim();
  return /^[,;:]/.test(body) || (found.length === 2 && body.length > 150);
});

// Text from a box -> { text, options, correct } where options were found.
// correct is an index into options, or -1 when the box held no answer.
export function parseQuestion(raw) {
  let text = String(raw || '').replace(/\s*\n\s*/g, ' ').replace(/\s+/g, ' ').trim();
  text = text.replace(QUESTION_NUMBER, '');

  let best = [];
  for (const labels of LABEL_SETS) {
    for (const wrap of WRAPS) {
      const found = findLabels(text, labels, wrap);
      if (found.length >= 2 && found.length > best.length && !midSentence(text, found)) best = found.map((f) => ({ ...f, labels }));
    }
  }
  if (best.length < 2) return { text, options: [], labels: [], correct: -1 };

  const options = best.map((f, i) => text.slice(f.end, best[i + 1]?.start ?? text.length).trim());

  // "Ans: B" after the last option
  let correct = -1;
  const last = options.length - 1;
  const answer = ANSWER.exec(options[last]);
  if (answer) {
    options[last] = options[last].slice(0, answer.index).trim();
    correct = best[0].labels.findIndex((l) => l.toLowerCase() === answer[1].toLowerCase());
    if (correct >= options.length) correct = -1;
  }
  return { text: text.slice(0, best[0].start).trim(), options, labels: best.map((f, i) => f.labels[i]), correct };
}
