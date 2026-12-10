// Finding the questions and their figures in a whole PDF, without any AI.
// Works on typed (digital) PDFs: it reads where the text and the drawings are.
// Pure functions over plain data, so they can be checked without a browser.
//
// Positions are page fractions (0..1) with y measured from the top.
import { groupLines, parseQuestion } from './pdfText.js';

// ── Drawings: where a page draws lines, shapes and pictures ─────────────────

const multiply = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

// pdf.js operator list -> boxes of everything drawn (paths and images).
// `viewport` is the page at scale 1; `OPS` is pdfjs.OPS.
export function drawingBoxes(opList, viewport, OPS) {
  const boxes = [];
  const stack = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  // Watermarks are drawn faint (a few percent opaque); real content isn't
  let alpha = 1;
  // A transparency group's opacity multiplies everything drawn inside it
  const groups = [];
  let groupAlpha = 1;
  const toPage = (x0, y0, x1, y1) => {
    const corners = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => {
      const [ux, uy] = apply(ctm, x, y);
      return viewport.convertToViewportPoint(ux, uy);
    });
    const xs = corners.map((c) => c[0] / viewport.width);
    const ys = corners.map((c) => c[1] / viewport.height);
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  };
  const { fnArray, argsArray } = opList;
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i];
    const args = argsArray[i];
    if (fn === OPS.save) stack.push([ctm, alpha]);
    else if (fn === OPS.restore) [ctm, alpha] = stack.pop() || [ctm, alpha];
    else if (fn === OPS.setGState) {
      // ca = fill opacity, CA = stroke opacity; the newest setting wins
      const set = (args?.[0] || []).filter(([key]) => key === 'ca' || key === 'CA').map(([, value]) => value);
      if (set.length) alpha = Math.min(...set);
    }
    else if (fn === OPS.transform) ctm = multiply(ctm, args);
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push([ctm, alpha]);
      if (args?.[0]) ctm = multiply(ctm, args[0]);
    } else if (fn === OPS.paintFormXObjectEnd) [ctm, alpha] = stack.pop() || [ctm, alpha];
    else if (fn === OPS.beginGroup) {
      groups.push(groupAlpha);
      groupAlpha *= alpha;
    } else if (fn === OPS.endGroup) groupAlpha = groups.pop() ?? 1;
    else if (alpha * groupAlpha < 0.35) continue; // nothing faint counts
    else if (fn === OPS.constructPath) {
      // [paint op, path data, [minX, minY, maxX, maxY]]; clipping paths aren't drawn
      const [op, , mm] = args || [];
      if (op !== OPS.endPath && mm && Number.isFinite(mm[0])) boxes.push(toPage(mm[0], mm[1], mm[2], mm[3]));
    } else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintImageMaskXObject) {
      boxes.push(toPage(0, 0, 1, 1)); // images fill the unit square
    }
  }
  const found = boxes.filter((b) => b.w >= 0 && b.h >= 0 && b.x < 1 && b.y < 1 && b.x + b.w > 0 && b.y + b.h > 0);
  // A page drawn as thousands of tiny shapes (text turned into outlines, hatching) would
  // make grouping slow: keep only the larger shapes there
  return found.length > 4000 ? found.filter((b) => b.w > 0.01 || b.h > 0.01).slice(0, 4000) : found;
}

const overlaps = (a, b, gap = 0) =>
  a.x - gap <= b.x + b.w && b.x - gap <= a.x + a.w && a.y - gap <= b.y + b.h && b.y - gap <= a.y + a.h;
const union = (a, b) => {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
// A little room around a box (text reaches below its baseline; trimming removes any excess)
const pad = (b, m) => {
  const x = Math.max(0, b.x - m), y = Math.max(0, b.y - m);
  return { x, y, w: Math.min(1, b.x + b.w + m) - x, h: Math.min(1, b.y + b.h + m) - y };
};
const centreIn = (it, b) => {
  const cx = it.x + it.w / 2, cy = it.y + it.h / 2;
  return cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h;
};

// "(A)", "B)", "c.", "[2]", but not "3.0"
const OPTION_LABEL = /^[([]?[A-Fa-f1-6](?:[)\]]|\.(?!\d))/;

// The run of words an item sits in: its neighbours on its line with small gaps
function runsOf(items) {
  const solid = items.filter((it) => it.str.trim());
  return (it) => {
    const cy = it.y + it.h / 2;
    const row = solid.filter((o) => Math.abs(o.y + o.h / 2 - cy) < Math.max(it.h, o.h) * 0.6).sort((a, b) => a.x - b.x);
    let lo = row.indexOf(it), hi = lo;
    while (lo > 0 && row[lo].x - (row[lo - 1].x + row[lo - 1].w) < 0.02) lo--;
    while (hi < row.length - 1 && row[hi + 1].x - (row[hi].x + row[hi].w) < 0.02) hi++;
    return row.slice(lo, hi + 1);
  };
}
const startsQuestionOrOption = (run) => run.some((o) => OPTION_LABEL.test(o.str.trim()) || QUESTION_START.test(o.str.trim()));

// Which text items are labels: short words standing on their own, not a word of
// a sentence, an option row or a question number
function labelTest(items, longest = 14) {
  const runOf = runsOf(items);
  return (it) => {
    const run = runOf(it);
    const str = run.map((o) => o.str.trim()).join(' ');
    return str.length <= longest && !startsQuestionOrOption(run);
  };
}

// Drawings close together -> one figure each. Lone rules, fraction bars, page
// borders and tiny marks are dropped; short labels beside a figure join it.
export function figureBoxes(drawings, items) {
  const GAP = 0.012;
  let groups = drawings.map((b) => ({ ...b }));
  for (let merged = true; merged;) {
    merged = false;
    for (let i = 0; i < groups.length && !merged; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        if (overlaps(groups[i], groups[j], GAP)) {
          groups[i] = union(groups[i], groups[j]);
          groups.splice(j, 1);
          merged = true;
          break;
        }
      }
    }
  }
  groups = groups.filter((g) =>
    g.w >= 0.04 && g.h >= 0.035          // not a rule, a fraction bar or an inline formula
    && !(g.w > 0.85 && g.h > 0.85));     // not a page border or background

  const solid = items.filter((it) => it.str.trim());
  const isLabel = labelTest(items);

  // Labels such as "12 V" or "θ" sit just outside the lines they name
  return groups.map((g) => {
    let box = g;
    for (const it of solid) {
      const str = it.str.trim();
      // Axis letters (v, t, x) can sit a little further out than longer labels
      const reach = str.length <= 3 ? 0.025 : 0.01;
      if (str.length <= 14 && overlaps(g, it, reach) && isLabel(it)) box = union(box, it);
    }
    return pad(box, 0.006);
  });
}

// ── Text: lines, columns, page furniture ────────────────────────────────────

const PAGE_NUMBER = /^(?:page\s*)?\d{1,4}(?:\s*(?:of|\/)\s*\d{1,4})?$/i;

// Text repeated at the same place on several pages (headers, footers, watermarks)
// and page numbers in the margins
function furnitureFilter(pages) {
  const key = (it) => `${it.str.trim().replace(/\d+/g, '#')}|${Math.round(it.y * 100)}`;
  const seen = new Map();
  for (const p of pages) {
    for (const k of new Set(p.items.map(key))) seen.set(k, (seen.get(k) || 0) + 1);
  }
  const margin = (it) => it.y < 0.08 || it.y + it.h > 0.92;
  // A question at the top of two pages isn't a header
  const repeated = (it) => pages.length > 1 && seen.get(key(it)) > 1 && it.str.trim().length <= 60 && !QUESTION_START.test(it.str.trim());
  // A page number stands alone on its line; a "1" before a question doesn't
  const alone = (it) => {
    const page = pages.find((p) => p.items.includes(it));
    return !page?.items.some((o) => o !== it && o.str.trim() && Math.abs((o.y + o.h / 2) - (it.y + it.h / 2)) < it.h * 0.6);
  };
  return (it) => it.str.trim() && !(margin(it) && ((PAGE_NUMBER.test(it.str.trim()) && alone(it)) || repeated(it)));
}

// Two-column pages: a gutter that almost nothing crosses, with real text on
// both sides (not just a grid of short options)
export function findGutter(items) {
  if (items.length < 12) return null;
  let best = null;
  for (let g = 0.35; g <= 0.65; g += 0.01) {
    const crossing = items.filter((it) => it.x < g - 0.004 && it.x + it.w > g + 0.004).length;
    if (!best || crossing < best.crossing) best = { g, crossing };
  }
  const left = items.filter((it) => it.x + it.w <= best.g + 0.004);
  const right = items.filter((it) => it.x >= best.g - 0.004);
  const wide = (list) => list.filter((it) => it.w > 0.18).length;
  if (best.crossing > Math.max(2, items.length * 0.05)) return null;
  if (left.length < items.length * 0.2 || right.length < items.length * 0.2) return null;
  if (wide(left) < 3 || wide(right) < 3) return null;
  // Text that runs straight across the middle (a sentence or formula split into
  // pieces there) means one column: real columns keep a clear gap between them on
  // every line, however few pieces happen to cross
  const rows = new Set();
  for (const a of left) {
    if (a.x + a.w < best.g - 0.06) continue;
    const touch = right.some((b) => Math.abs(b.y + b.h / 2 - (a.y + a.h / 2)) < Math.min(a.h, b.h) * 0.5
      && b.x - (a.x + a.w) < 0.02);
    if (touch) rows.add(Math.round((a.y + a.h / 2) * 200));
  }
  if (rows.size >= 2) return null;
  return best.g;
}

// ── Questions ──────────────────────────────────────────────────────────────

// "1.", "12)", "Q3.", "Q.4", "Question 5:", but not "2.5" or "(1)"
const QUESTION_START = /^(?:Q(?:ue(?:stion)?)?\s*\.?\s*(?:No\.?\s*)?)?(\d{1,3})\s*[.):](?!\d)\s*|^Q(?:ue(?:stion)?)?\s*\.?\s*(\d{1,3})\b\s*/i;
const STOP = /^\s*(?:answer\s*keys?|answers?|solutions?|hints?(?:\s*(?:and|&)\s*solutions?)?)\s*[:.\-–]?\s*$/i;

// Longest runs of question numbers going up by one, in reading order. Short
// runs inside questions (options numbered 1) 2) 3)) and numbered instructions
// lose to the real questions, which carry options.
function chains(cands) {
  const used = new Set();
  const out = [];
  for (;;) {
    const best = [];
    const prev = [];
    let top = -1;
    for (let i = 0; i < cands.length; i++) {
      if (used.has(i)) continue;
      best[i] = 1; prev[i] = -1;
      for (let j = 0; j < i; j++) {
        // On a tie the nearest earlier number wins, so "3. ..." in the instructions
        // doesn't get joined to question 4
        if (!used.has(j) && cands[j].n === cands[i].n - 1 && best[j] + 1 >= best[i]) { best[i] = best[j] + 1; prev[i] = j; }
      }
      if (top < 0 || best[i] > best[top]) top = i;
    }
    if (top < 0 || best[top] < 2) break;
    const chain = [];
    for (let i = top; i >= 0; i = prev[i]) chain.unshift(i);
    chain.forEach((i) => used.add(i));
    out.push(chain);
  }
  return out;
}

const FIRST_OPTION = /^\s*(?:\(\s*[Aa1]\s*\)|\[[Aa1]\]|[Aa]\s*[.)])\s*/;
const ANY_OPTION = /^\s*(?:\(\s*[A-Fa-f1-6]\s*\)|\[[A-Fa-f1-6]\]|[A-Fa-f]\s*[.)])\s*/;

// Questions without numbers: the lines just above each first option "(A)", up to a
// blank gap or the previous question's options
function unnumbered(lines, end) {
  const starts = [];
  let from = 0;
  for (let i = 0; i < end; i++) {
    if (!FIRST_OPTION.test(lines[i].text)) continue;
    let s = i;
    while (s - 1 >= from) {
      const above = lines[s - 1], here = lines[s];
      const sameFlow = above.page === here.page && above.col === here.col;
      const height = here.bottom - here.y;
      if (!sameFlow || ANY_OPTION.test(above.text) || here.y - above.bottom > 1.2 * height) break;
      s--;
    }
    if (s < i) starts.push({ i: s, n: starts.length + 1 });
    let j = i + 1;
    while (j < end && ANY_OPTION.test(lines[j].text)) j++;
    from = j;
    i = j - 1;
  }
  return starts.length >= 2 ? starts : [];
}

// pages: [{ page, items, drawings }] -> {
//   questions: [{ number, text, page, textBox, figure }], answers: Map(number -> index),
//   scanned: true when no page had text }
export function detectQuestions(pages) {
  const keep = furnitureFilter(pages);
  const lines = []; // every line in reading order: { ...line, page, col, order }
  const figures = []; // { page, col, box, order }

  for (const p of pages) {
    const items = p.items.filter(keep);
    const gutter = findGutter(items);
    const colOf = (b) => (gutter !== null && b.x + (b.w || 0) / 2 > gutter ? 1 : 0);
    // Labels inside a figure belong to the picture; lines of the question that a
    // figure box reaches over (an option row just under it) stay with the question
    // (a line running out past the figure's side, or one with a question number or
    // option label, is the question's; text kept inside it, even a table row, is the picture's)
    const runOf = runsOf(items);
    const inFigure = (it, box) => {
      const run = runOf(it);
      const x0 = Math.min(...run.map((o) => o.x)), x1 = Math.max(...run.map((o) => o.x + o.w));
      return !startsQuestionOrOption(run) && x0 >= box.x - 0.02 && x1 <= box.x + box.w + 0.02;
    };
    const figs = figureBoxes(p.drawings || [], items).map((f) => {
      let box = f;
      for (const it of items) {
        if (!it.str.trim() || !centreIn(it, box) || inFigure(it, box)) continue;
        const cut = it.y + it.h / 2 > box.y + box.h / 2
          ? { ...box, h: it.y - 0.003 - box.y }
          : { ...box, y: it.y + it.h + 0.003, h: box.y + box.h - (it.y + it.h + 0.003) };
        if (cut.h >= 0.035) box = cut;
      }
      return box;
    });
    const text = items.filter((it) => !figs.some((f) => centreIn(it, f) && inFigure(it, f)));
    for (const col of gutter === null ? [0] : [0, 1]) {
      const colItems = text.filter((it) => (gutter === null ? true : (it.x < gutter - 0.004 ? 0 : 1) === col));
      for (const l of groupLines(colItems)) lines.push({ ...l, page: p.page, col });
    }
    for (const f of figs) figures.push({ page: p.page, col: colOf(f), box: f });
  }
  if (!lines.length) return { questions: [], answers: new Map(), scanned: true };

  const pos = (o) => o.page * 10 + o.col; // reading order: page, then column, then top to bottom
  const before = (a, b) => pos(a) - pos(b) || a.y - b.y;
  lines.sort(before);

  // Lines that start like a question, near the left edge of their column
  const left = new Map();
  for (const l of lines) {
    const k = pos(l);
    left.set(k, Math.min(left.get(k) ?? 1, l.x));
  }
  const cands = [];
  lines.forEach((l, i) => {
    const m = QUESTION_START.exec(l.text);
    let n = m ? Number(m[1] || m[2]) : null;
    // A number standing on its own before the text: "1    A ball is thrown…"
    const [first, second] = l.items.filter((it) => it.str.trim());
    if (n === null && second && /^\d{1,3}$/.test(first.str.trim()) && second.x - (first.x + first.w) > 0.008) n = Number(first.str.trim());
    if (n !== null && l.x <= left.get(pos(l)) + 0.06) cands.push({ i, n, bare: !m, indent: l.x - left.get(pos(l)), short: l.text.length < 30 });
  });
  // Options numbered like questions ("1. 5 m" / "2. 10 m" on short lines one after another) aren't questions
  const optionLike = new Set();
  cands.forEach((c, k) => {
    const prev = cands[k - 1], next = cands[k + 1];
    if (c.short && ((prev?.short && prev.n === c.n - 1 && c.i - prev.i <= 2) || (next?.short && next.n === c.n + 1 && next.i - c.i <= 2))) optionLike.add(c);
  });
  const questionCands = cands.filter((c) => !optionLike.has(c));

  // Where the questions stop (an answer key or solutions heading)
  const stopAt = lines.findIndex((l, i) => i > (questionCands[0]?.i ?? 0) && STOP.test(l.text));
  const end = stopAt >= 0 ? stopAt : lines.length;

  const blockText = (from, to) => lines.slice(from, to).map((l) => l.text).join('\n');
  // Runs of numbers going up by one, kept where most of the questions have options
  // (numbered instructions don't)
  const pickStarts = (list) => {
    const usable = list.filter((c) => c.i < end);
    const picked = [];
    for (const chain of chains(usable)) {
      const members = chain.map((k) => usable[k]);
      const withOptions = members.filter((m, k) => {
        const to = members[k + 1]?.i ?? Math.min(end, m.i + 40);
        return parseQuestion(blockText(m.i, to)).options.length >= 2;
      }).length;
      if (withOptions >= Math.ceil(members.length / 2)) picked.push(...members);
    }
    return picked.sort((a, b) => a.i - b.i);
  };
  // Question numbers line up at one indent; try each indent on its own too, in
  // case options or sub-parts are numbered the same way
  let starts = pickStarts(questionCands);
  const byIndent = new Map();
  for (const c of questionCands) {
    const k = Math.round(c.indent / 0.015);
    byIndent.set(k, [...(byIndent.get(k) || []), c]);
  }
  for (const group of byIndent.values()) {
    const s = pickStarts(group);
    if (s.length > starts.length) starts = s;
  }
  // No numbers at all: each list of options (A)… marks a question, and the
  // paragraph above it is the question
  if (!starts.length) starts = unnumbered(lines, end);

  const questions = starts.map((s, k) => {
    const to = starts[k + 1]?.i ?? end;
    const own = lines.slice(s.i, to);
    // The box drawn on the page: the question's lines in its first column
    const first = own.filter((l) => pos(l) === pos(own[0]));
    const x = Math.min(...first.map((l) => l.x)), y = Math.min(...first.map((l) => l.y));
    const textBox = {
      page: own[0].page,
      ...pad({ x, y, w: Math.max(...first.map((l) => l.right)) - x, h: Math.max(...first.map((l) => l.bottom)) - y }, 0.006),
    };
    // A bare number ("1   Which…") isn't part of the question
    const text = s.bare ? blockText(s.i, to).replace(/^\s*\d{1,3}\s+/, '') : blockText(s.i, to);
    return { number: s.n, text, page: own[0].page, textBox, startLine: lines[s.i], endLine: lines[to] || null, figure: null };
  });

  // Each figure goes to the question it sits in: the last one starting before it
  for (const f of figures) {
    const at = { page: f.page, col: f.col, y: f.box.y + f.box.h / 2 };
    let owner = null;
    for (const q of questions) if (before(q.startLine, at) <= 0) owner = q;
    if (!owner || (owner.endLine && before(owner.endLine, at) <= 0)) continue; // header, or past the questions
    const box = { page: f.page, ...f.box };
    // Two pieces of one drawing on the same page become one figure; otherwise keep the bigger
    if (!owner.figure) owner.figure = box;
    else if (owner.figure.page === f.page) owner.figure = { page: f.page, ...union(owner.figure, f.box) };
    else if (f.box.w * f.box.h > owner.figure.w * owner.figure.h) owner.figure = box;
  }

  // Answer key after the questions: "1. (B)  2-c  3) A" ...
  const answers = new Map();
  if (stopAt >= 0) {
    const key = lines.slice(stopAt + 1).map((l) => l.text).join(' ');
    // Letters ("3. (b)", "4-C") or option numbers ("5-(2)", "6. (4)"; these need a mark between)
    const letters = /(?:^|[\s,;|])(\d{1,3})\s*[.):\-–]?\s*\(?([A-Da-d])\)?(?=$|[\s,;|.])/g;
    const numbers = /(?:^|[\s,;|])(\d{1,3})\s*(?:[.):\-–]\s*\(?([1-6])\)?|\(([1-6])\))(?=$|[\s,;|.])/g;
    for (let m; (m = letters.exec(key));) {
      if (!answers.has(Number(m[1]))) answers.set(Number(m[1]), m[2].toUpperCase().charCodeAt(0) - 65);
    }
    for (let m; (m = numbers.exec(key));) {
      if (!answers.has(Number(m[1]))) answers.set(Number(m[1]), Number(m[2] || m[3]) - 1);
    }
  }

  return {
    questions: questions.map(({ startLine, endLine, ...q }) => q), // eslint-disable-line no-unused-vars
    answers,
    scanned: false,
  };
}
