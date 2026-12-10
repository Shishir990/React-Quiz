// Rebuilding maths from a PDF page, without any AI.
// A PDF only stores characters and where they sit, so a fraction is two short
// pieces of text with a line between them, and x² is a small "2" raised beside an
// "x". These functions turn that layout back into LaTeX between $ signs.
// Pure functions over plain data (page fractions, y from the top).

// Marks a piece of LaTeX inside text until the line is finished
export const MATH_OPEN = '\u0001';
export const MATH_CLOSE = '\u0002';
export const asMath = (tex) => MATH_OPEN + tex + MATH_CLOSE;
const MATH_PART = new RegExp(`${MATH_OPEN}([^${MATH_CLOSE}]*)${MATH_CLOSE}`, 'g');
export const FORMULA_PLACEHOLDER = '[formula]';

const SUPERSCRIPTS = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁺': '+', '⁻': '-', '⁼': '=', '⁽': '(', '⁾': ')', 'ⁿ': 'n', 'ⁱ': 'i' };
const SUBSCRIPTS = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9', '₊': '+', '₋': '-', '₌': '=', '₍': '(', '₎': ')', 'ₓ': 'x', 'ₙ': 'n' };

// Symbols KaTeX should get as commands inside a formula
const SYMBOLS = {
  'α': '\\alpha', 'β': '\\beta', 'γ': '\\gamma', 'δ': '\\delta', 'ε': '\\epsilon', 'ζ': '\\zeta', 'η': '\\eta',
  'θ': '\\theta', 'κ': '\\kappa', 'λ': '\\lambda', 'μ': '\\mu', 'ν': '\\nu', 'ξ': '\\xi', 'π': '\\pi', 'ρ': '\\rho',
  'σ': '\\sigma', 'τ': '\\tau', 'φ': '\\phi', 'ϕ': '\\phi', 'χ': '\\chi', 'ψ': '\\psi', 'ω': '\\omega',
  'Γ': '\\Gamma', 'Δ': '\\Delta', 'Θ': '\\Theta', 'Λ': '\\Lambda', 'Π': '\\Pi', 'Σ': '\\Sigma', 'Φ': '\\Phi', 'Ψ': '\\Psi', 'Ω': '\\Omega',
  '×': '\\times', '÷': '\\div', '·': '\\cdot', '±': '\\pm', '∓': '\\mp', '≤': '\\le', '≥': '\\ge', '≠': '\\neq',
  '≈': '\\approx', '∝': '\\propto', '∞': '\\infty', '→': '\\to', '⇒': '\\Rightarrow', '∫': '\\int', '∑': '\\sum',
  '∂': '\\partial', '∇': '\\nabla', '°': '^{\\circ}', '−': '-', '′': "'", '∈': '\\in', '∠': '\\angle',
};

const unicodeScripts = (s) => s
  .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ]+/g, (m) => asMath(`^{${[...m].map((c) => SUPERSCRIPTS[c]).join('')}}`))
  .replace(/[₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₓₙ]+/g, (m) => asMath(`_{${[...m].map((c) => SUBSCRIPTS[c]).join('')}}`));

// x^{a}^{b} is an error in LaTeX: one script holds both
const mergeScripts = (s) => {
  let out = s;
  for (let prev = ''; prev !== out;) {
    prev = out;
    out = out.replace(/\^\{([^{}]*)\}\s*\^\{([^{}]*)\}/g, '^{$1$2}').replace(/_\{([^{}]*)\}\s*_\{([^{}]*)\}/g, '_{$1$2}');
  }
  return out;
};

// A brace written in the question ("{x : x > 2}") is text, not LaTeX grouping: the
// ones left without a partner are shown as braces
const balance = (s) => {
  const out = [...s];
  const open = [];
  out.forEach((c, i) => {
    if (out[i - 1] === '\\') return;
    if (c === '{') open.push(i);
    else if (c === '}') { if (open.length) open.pop(); else out[i] = '\\}'; }
  });
  for (const i of open) out[i] = '\\{';
  return out.join('');
};

const toTex = (s) => balance(mergeScripts([...s].map((c) => (SYMBOLS[c] ? `${SYMBOLS[c]}${/^\\[a-zA-Z]+$/.test(SYMBOLS[c]) ? ' ' : ''}` : c)).join('').replace(/\s+$/, '')));

// Text with marked maths -> text with $...$. Each formula takes in the characters
// it's attached to ("x" in x², "v" in v₀), and formulas joined without a space
// become one ("x²+y²").
export function finishMath(raw) {
  // Word and other editors write maths in "mathematical italic" letters: 𝑥 -> x
  // Circled option labels: ① -> (1), Ⓐ -> (A)
  const circled = raw
    .replace(/[\u2460-\u2465]/g, (c) => `(${c.charCodeAt(0) - 0x245f})`)
    .replace(/[\u24b6-\u24bb]/g, (c) => `(${String.fromCharCode(c.charCodeAt(0) - 0x24b6 + 65)})`)
    .replace(/[\u24d0-\u24d5]/g, (c) => `(${String.fromCharCode(c.charCodeAt(0) - 0x24d0 + 97)})`);
  let text = unicodeScripts(circled).split(MATH_PART)
    .map((part, i) => (i % 2 ? asMath(part) : part.normalize('NFKC')))
    .join('');
  text = text.replace(/√\s*(\([^()]*\)|[A-Za-z0-9.]+)/g, (_, r) => asMath(`\\sqrt{${r.replace(/^\((.*)\)$/, '$1')}}`));
  if (!text.includes(MATH_OPEN)) return text;

  // parts alternate: text, maths, text, maths, ..., text
  const parts = text.split(MATH_PART);
  const out = [];
  let math = null; // the formula being built
  for (let i = 0; i < parts.length; i++) {
    if (i % 2 === 1) {
      math = (math ?? '') + parts[i];
      continue;
    }
    let plain = parts[i];
    if (math !== null) {
      // Text right after a formula, with no space, belongs to it when another formula follows ("x²+y²")
      const glue = /^\S{1,6}/.exec(plain);
      if (i + 1 < parts.length && (plain === '' || (glue && glue[0].length === plain.length))) {
        math += plain;
        continue;
      }
      out.push(`$${toTex(math)}$`);
      math = null;
    }
    if (i + 1 < parts.length) {
      // The characters the next formula is attached to ("x" in x²), not a whole word
      const tail = /[A-Za-z0-9()[\]{}|.α-ωΑ-Ω/+\-−=]{1,8}$/.exec(plain);
      if (tail && !/^[.,;:]/.test(tail[0])) {
        out.push(plain.slice(0, tail.index));
        math = tail[0];
        continue;
      }
    }
    out.push(plain);
  }
  if (math !== null) out.push(`$${toTex(math)}$`);
  return out.join('');
}

// Superscripts and subscripts in one line of text items: smaller text whose
// baseline sits above or below the line's
export function markScripts(items) {
  // Measure against ordinary text, not a rebuilt fraction (which is taller)
  const plain = items.filter((it) => !it.str.includes(MATH_OPEN) && it.str.trim());
  if (items.length < 2 || !plain.length) return items;
  const main = plain.reduce((a, b) => (b.str.trim().length > a.str.trim().length ? b : a));
  // Needs a real word to measure against; a row of single symbols (① 2 ② 3) has none
  if (main.str.trim().length < 3) return items;
  const base = main.y + main.h;
  const marked = items.map((it) => {
    const s = it.str.trim();
    if (it === main || !s || s.length > 10 || it.h > 0.85 * main.h || s.includes(MATH_OPEN)) return it;
    const b = it.y + it.h;
    if (b < base - 0.25 * main.h) return { ...it, str: asMath(`^{${s}}`), sup: s };
    if (b > base + 0.12 * main.h) return { ...it, str: asMath(`_{${s}}`), sub: s };
    return it;
  });
  // A small number over another with no bar between, like ½ set in two pieces, is a fraction
  return marked.flatMap((it) => {
    if (!it.sup) return it.sub && marked.some((o) => o.sup && stacked(o, it)) ? [] : [it];
    const under = marked.find((o) => o.sub && stacked(it, o));
    if (!under) return [it];
    const x = Math.min(it.x, under.x);
    return [{ str: asMath(`\\frac{${it.sup}}{${under.sub}}`), x, y: it.y, w: Math.max(it.x + it.w, under.x + under.w) - x, h: under.y + under.h - it.y }];
  }).map(({ sup, sub, ...it }) => it); // eslint-disable-line no-unused-vars
}

// One piece above the other, sharing most of their width
const stacked = (a, b) => {
  const shared = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  return shared > 0.5 * Math.min(a.w, b.w) && b.y >= a.y + a.h * 0.5;
};

const centreX = (it) => it.x + it.w / 2;
// Text inside a fraction: pieces that touch join without a space, and a smaller
// piece raised or lowered against the largest is a script (a₀ in a₀/2)
const innerText = (list) => {
  const sorted = [...list].sort((a, b) => a.x - b.x);
  const big = sorted.reduce((a, b) => (b.h > a.h ? b : a));
  const base = big.y + big.h;
  return sorted.map((it, k) => {
    const s = it.str.trim();
    let str = s;
    if (it !== big && it.h < 0.85 * big.h && s.length <= 10) {
      if (it.y + it.h > base + 0.12 * big.h) str = `_{${s}}`;
      else if (it.y + it.h < base - 0.25 * big.h) str = `^{${s}}`;
    }
    const prev = sorted[k - 1];
    const gap = prev ? it.x - (prev.x + prev.w) : 0;
    return (k && gap > 0.15 * big.h ? ' ' : '') + str;
  }).join('').replace(/\s+/g, ' ').trim();
};
const gather = (list) => {
  const x = Math.min(...list.map((i) => i.x)), y = Math.min(...list.map((i) => i.y));
  return { x, y, w: Math.max(...list.map((i) => i.x + i.w)) - x, h: Math.max(...list.map((i) => i.y + i.h)) - y };
};
const overlaps = (a, b, gap = 0) =>
  a.x - gap <= b.x + b.w && b.x - gap <= a.x + a.w && a.y - gap <= b.y + b.h && b.y - gap <= a.y + a.h;

// One page: fractions and roots drawn with lines become LaTeX text items, and
// small pictures inside a line of text (a formula pasted as an image) become a
// [formula] marker instead of a figure.
// Returns new { items, drawings } (the lines and pictures used up are removed).
export function preparePage(items, drawings) {
  let text = items.filter((it) => it.str.trim());
  const used = new Set();
  // Short horizontal lines: fraction bars and root bars
  const rules = drawings
    .map((d, i) => ({ ...d, i }))
    .filter((d) => d.h <= 0.0025 && d.w >= 0.003 && d.w <= 0.15)
    .sort((a, b) => a.w - b.w); // inner fractions first

  // Table borders aren't fraction bars: a short line with an upright line at either end is a cell edge
  const uprights = drawings.filter((d) => d.w <= 0.0025 && d.h >= 0.006);
  const inGrid = (r) => uprights.some((u) => u.y <= r.y + 0.003 && u.y + u.h >= r.y - 0.003
    && (Math.abs(u.x - r.x) < 0.004 || Math.abs(u.x - (r.x + r.w)) < 0.004));

  for (const r of rules) {
    if (inGrid(r)) continue;
    const under = (it) => it.y >= r.y - 0.004 && it.y <= r.y + 0.022 && centreX(it) >= r.x - 0.002 && centreX(it) <= r.x + r.w + 0.002;
    // A root: √ just left of the bar, the expression under it
    const sign = text.find((it) => /√$/.test(it.str.trim()) && Math.abs(it.x + it.w - r.x) < 0.012 && it.y <= r.y + 0.012 && it.y + it.h >= r.y - 0.004);
    if (sign) {
      const inside = text.filter((it) => it !== sign && under(it));
      if (inside.length) {
        const box = gather(inside);
        const rest = sign.str.trim().replace(/√$/, '');
        text = text.filter((it) => it !== sign && !inside.includes(it));
        if (rest) text.push({ ...sign, str: rest, w: Math.max(0, r.x - sign.x - 0.004) });
        text.push({ str: asMath(`\\sqrt{${finishInner(innerText(inside))}}`), x: sign.x, y: box.y, w: r.x + r.w - sign.x, h: box.h });
        used.add(r.i);
        continue;
      }
    }
    // A fraction: text just above and just below the bar, within its width
    const over = text.filter((it) => it.y + it.h >= r.y - 0.022 && it.y + it.h <= r.y + 0.004 && centreX(it) >= r.x - 0.002 && centreX(it) <= r.x + r.w + 0.002);
    // Only the row touching the bar on each side, not the line of text beyond it
    const lowest = Math.max(...over.map((it) => it.y + it.h));
    const nearest = over.find((it) => it.y + it.h === lowest);
    const above = over.filter((it) => it.y + it.h >= lowest - 0.6 * Math.min(it.h, nearest?.h ?? it.h));
    const beneath = text.filter((it) => !above.includes(it) && under(it));
    const highest = Math.min(...beneath.map((it) => it.y));
    const top = beneath.find((it) => it.y === highest);
    const below = beneath.filter((it) => it.y <= highest + 0.6 * Math.min(it.h, top?.h ?? it.h));
    if (!above.length || !below.length) continue;
    const num = gather(above), den = gather(below);
    // Both sides fit over the bar: not an underline with a line of text under it
    if (num.w > r.w * 1.3 + 0.01 || den.w > r.w * 1.3 + 0.01) continue;
    text = text.filter((it) => !above.includes(it) && !below.includes(it));
    text.push({ str: asMath(`\\frac{${finishInner(innerText(above))}}{${finishInner(innerText(below))}}`), x: r.x, y: num.y, w: r.w, h: den.y + den.h - num.y });
    used.add(r.i);
  }

  // Small pictures with text right beside them, on the same line, are formulas
  let left = drawings.filter((_, i) => !used.has(i));
  // (grouped as loosely as figures are, so a label beside part of a diagram doesn't count)
  const pictures = groupDrawings(left.filter((d) => !(d.h <= 0.0025 && d.w <= 0.15)), 0.012);
  for (const p of pictures) {
    if (p.h > 0.045 || p.w > 0.5) continue;
    const beside = text.find((it) => {
      const cy = it.y + it.h / 2;
      if (cy < p.y - 0.004 || cy > p.y + p.h + 0.004) return false;
      const gapLeft = p.x - (it.x + it.w), gapRight = it.x - (p.x + p.w);
      return (gapLeft >= -0.004 && gapLeft <= 0.03) || (gapRight >= -0.004 && gapRight <= 0.03);
    });
    if (!beside) continue;
    // Any text drawn inside the picture is part of it
    text = text.filter((it) => !(centreX(it) >= p.x && centreX(it) <= p.x + p.w && it.y + it.h / 2 >= p.y && it.y + it.h / 2 <= p.y + p.h));
    text.push({ str: FORMULA_PLACEHOLDER, x: p.x, y: beside.y, w: p.w, h: beside.h });
    left = left.filter((d) => !overlaps(d, p, 0.001));
  }
  return { items: text, drawings: left };
}

// LaTeX for text inside a fraction or root: its own ², ₀ and symbols, no $ signs
function finishInner(s) {
  return toTex(unicodeScripts(s.normalize('NFKC')).replace(MATH_PART, '$1'));
}

// Drawings that touch -> one box each (pieces of one picture or one formula)
export function groupDrawings(drawings, gap = 0.004) {
  const groups = drawings.map((b) => ({ x: b.x, y: b.y, w: b.w, h: b.h }));
  for (let merged = true; merged;) {
    merged = false;
    for (let i = 0; i < groups.length && !merged; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        if (overlaps(groups[i], groups[j], gap)) {
          const a = groups[i], b = groups[j];
          const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
          groups[i] = { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
          groups.splice(j, 1);
          merged = true;
          break;
        }
      }
    }
  }
  return groups;
}
