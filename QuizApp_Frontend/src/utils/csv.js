// CSV helpers for the bulk question import

export const MAX_IMPORT = 500;
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const DIFFICULTIES = ['easy', 'medium', 'hard'];
// Byte-order mark: Excel needs it to read UTF-8 symbols like π or ²
const BOM = String.fromCharCode(0xFEFF);

// Columns in the template, in order
const HEADERS = ['question', 'option_a', 'option_b', 'option_c', 'option_d', 'option_e', 'option_f', 'correct', 'explanation', 'difficulty', 'category'];

// Header spellings people are likely to use, mapped to our column names
const ALIASES = {
  question: 'question', text: 'question', 'question text': 'question',
  correct: 'correct', 'correct answer': 'correct', answer: 'correct', correct_answer: 'correct',
  explanation: 'explanation', why: 'explanation',
  difficulty: 'difficulty', level: 'difficulty',
  category: 'category', topic: 'category',
};
LETTERS.forEach((l, i) => {
  const key = `option_${l.toLowerCase()}`;
  [key, `option ${l.toLowerCase()}`, `option${l.toLowerCase()}`, `option ${i + 1}`, `option_${i + 1}`, `option${i + 1}`, l.toLowerCase()]
    .forEach((alias) => { ALIASES[alias] = key; });
});

// RFC 4180 CSV: quoted fields, "" escapes, commas and line breaks inside quotes.
// The delimiter (comma, semicolon or tab) is detected from the header line,
// since Excel uses semicolons in some regions.
export function parseCSV(input) {
  const text = input.startsWith(BOM) ? input.slice(1) : input;
  const firstLine = text.split(/\r?\n/, 1)[0];
  const delimiter = [',', ';', '\t']
    .map((d) => [d, firstLine.split(d).length])
    .sort((a, b) => b[1] - a[1])[0][0];

  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(field); field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row);
      row = []; field = '';
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  // Drop completely empty lines (e.g. trailing ones Excel adds)
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

const csvCell = (value) => (/[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

// ── Exports ──

// Spreadsheets run a cell that starts with = + - @ as a formula, so text people typed
// (a player named "=HYPERLINK(...)") could do things when an admin opens the file.
// Such text gets a leading apostrophe, which Excel and Sheets show as plain text.
const safeText = (text) => (/^[=+\-@\t\r]/.test(text) ? `'${text}` : text);

const exportCell = (value) => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (value instanceof Date) return csvDate(value);
  return csvCell(safeText(String(value)));
};

// Local date and time in a form every spreadsheet reads as a date: 2026-11-19 14:05
export function csvDate(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Build a CSV from rows of data.
 *   columns  [{ header: 'Score (%)', value: (row) => row.percentage }]
 * Values are written as they come: numbers stay numbers (so they sum and sort in a
 * spreadsheet), true/false become Yes/No, Dates become local date-times.
 */
export function toCSV(columns, rows) {
  const lines = [
    columns.map((c) => exportCell(c.header)).join(','),
    ...rows.map((row) => columns.map((c) => exportCell(c.value(row))).join(',')),
  ];
  return BOM + lines.join('\r\n') + '\r\n';
}

// Download rows as "<name>-2026-11-19.csv"
export function exportCSV(name, columns, rows) {
  const today = csvDate(new Date()).slice(0, 10);
  const slug = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'export';
  downloadFile(`${slug}-${today}.csv`, toCSV(columns, rows));
}

// Questions in the import template's columns, so an export can be edited and imported
// again (the correct answer is written as its letter)
export function questionsCSV(questions, categoryNameOf) {
  const rows = questions.map((q) => {
    const options = LETTERS.map((_, i) => q.options?.[i] ?? '');
    const correct = LETTERS[(q.options || []).indexOf(q.correctAnswer)] || q.correctAnswer || '';
    return [q.text, ...options, correct, q.explanation || '', q.difficulty || 'medium', categoryNameOf(q)];
  });
  return BOM + [HEADERS, ...rows].map((r) => r.map((v) => csvCell(safeText(String(v ?? '')))).join(',')).join('\r\n') + '\r\n';
}

// A ready-to-fill template. The BOM makes Excel read symbols like π or ² correctly.
export function templateCSV(categoryName = 'Science') {
  const rows = [
    HEADERS,
    ['What is the chemical symbol for water?', 'H2O', 'CO2', 'O2', 'NaCl', '', '', 'A', 'Two hydrogen atoms bonded to one oxygen atom.', 'easy', categoryName],
    ['Which planet is known as the Red Planet?', 'Venus', 'Mars', 'Jupiter', 'Saturn', '', '', 'Mars', '', 'medium', categoryName],
    // Maths: LaTeX between $ signs is drawn as real notation in the app
    ['Evaluate $\\int_0^1 x^2\\,dx$', '$\\frac{1}{3}$', '$\\frac{1}{2}$', '$1$', '$\\frac{2}{3}$', '', '', 'A', 'Since $\\int x^2\\,dx = \\frac{x^3}{3}$, the value is $\\frac{1}{3}$.', 'hard', categoryName],
  ];
  return BOM + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function downloadFile(name, content, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Turn parsed CSV rows into checked import items.
 *   categories       all categories ({ _id, name })
 *   defaultCategory  id used when a row has no category column/value
 *   existing         current questions, to flag duplicates
 * Returns { items, missingColumns } where each item is
 *   { line, data?, error?, duplicate, categoryName }
 */
// The header row, read with the spelling aliases above: which column holds what,
// and which required columns are missing. Shared by both importers.
function readHeader(rows) {
  const header = rows[0].map((h) => ALIASES[norm(h)] || null);
  const col = (name) => header.indexOf(name);
  const missingColumns = ['question', 'option_a', 'option_b', 'correct'].filter((c) => col(c) === -1);
  // One cell of a row. A leading apostrophe before = + - @ is the formula guard our
  // exports add: drop it.
  const cell = (cells, name) => (col(name) === -1 ? '' : String(cells[col(name)] ?? '').trim().replace(/^'(?=[=+\-@])/, ''));
  return { col, missingColumns, cell };
}

// The options of a row (empty cells skipped) and its correct answer: "B" means
// option B, otherwise the cell must match an option's text. index is -1 when it doesn't.
function readOptions(cells, cell) {
  const options = LETTERS.map((l) => cell(cells, `option_${l.toLowerCase()}`)).filter(Boolean);
  const correctRaw = cell(cells, 'correct');
  const letterIndex = LETTERS.indexOf(correctRaw.toUpperCase());
  const index = correctRaw.length === 1 && letterIndex !== -1
    ? (letterIndex < options.length ? letterIndex : -1)
    : options.findIndex((o) => norm(o) === norm(correctRaw));
  return { options, correctRaw, index };
}

export function checkRows(rows, { categories, defaultCategory, existing }) {
  if (rows.length < 2) return { items: [], missingColumns: [], empty: true };

  const { missingColumns, cell: readCell } = readHeader(rows);
  if (missingColumns.length) return { items: [], missingColumns };

  const byId = new Map(categories.map((c) => [c._id, c]));
  // Names are matched case-insensitively, but the server allows "JEE-Maths" and
  // "JEE-maths" side by side. Prefer the category being imported into, then an
  // exact-case match, so rows never silently land in a look-alike category.
  const findByName = (cell) => {
    const matches = categories.filter((c) => norm(c.name) === norm(cell));
    return matches.find((c) => c._id === defaultCategory)
      || matches.find((c) => c.name.trim() === cell.trim())
      || matches[0];
  };
  const known = new Set(existing.map((q) => `${q.category?._id || q.category}|${norm(q.text)}`));
  const seenInFile = new Set();

  const items = rows.slice(1).map((cells, i) => {
    const line = i + 2; // spreadsheet row number (header is row 1)
    const get = (name) => readCell(cells, name);

    const text = get('question');
    const options = LETTERS.map((l) => get(`option_${l.toLowerCase()}`)).filter(Boolean);
    const correctRaw = get('correct');
    const letterIndex = LETTERS.indexOf(correctRaw.toUpperCase());
    // "B" means option B; otherwise the cell must match an option's text
    const correctAnswer = correctRaw.length === 1 && letterIndex !== -1
      ? options[letterIndex] || ''
      : options.find((o) => norm(o) === norm(correctRaw)) || '';
    const difficulty = norm(get('difficulty')) || 'medium';
    const categoryCell = get('category');
    const category = categoryCell ? findByName(categoryCell) : byId.get(defaultCategory);

    let error = null;
    if (!text) error = 'Question is empty';
    else if (options.length < 2) error = 'Needs at least two options';
    else if (new Set(options.map(norm)).size !== options.length) error = 'Two options are the same';
    else if (!correctRaw) error = 'Correct answer is empty';
    else if (!correctAnswer) error = `Correct answer "${correctRaw}" doesn't match an option`;
    else if (!DIFFICULTIES.includes(difficulty)) error = `Difficulty "${get('difficulty')}" should be easy, medium or hard`;
    else if (!category) error = categoryCell ? `No category named "${categoryCell}"` : 'Choose a category for rows without one';

    const key = category ? `${category._id}|${norm(text)}` : null;
    const duplicate = !error && (known.has(key) || seenInFile.has(key));
    if (key) seenInFile.add(key);

    return {
      line,
      error,
      duplicate,
      categoryName: category?.name || categoryCell || '—',
      text,
      correctAnswer,
      data: error ? null : {
        text, options, correctAnswer, difficulty,
        explanation: get('explanation'),
        category: category._id,
      },
    };
  });

  return { items, missingColumns: [] };
}

// ── Player quizzes (Quiz builder) ──

/**
 * Turn parsed CSV rows into questions for the quiz builder. Same columns as the admin
 * template (category and difficulty are ignored), checked against the builder's limits.
 *   limits  QUIZ_LIMITS from utils/userQuiz.js
 * Returns { items, missingColumns } where each item is
 *   { line, text, error?, question? }  and question is { text, options, correct, explanation }
 */
export function checkQuizRows(rows, limits) {
  if (rows.length < 2) return { items: [], missingColumns: [] };
  const { missingColumns, cell } = readHeader(rows);
  if (missingColumns.length) return { items: [], missingColumns };

  const items = rows.slice(1).map((cells, i) => {
    const line = i + 2; // spreadsheet row number (header is row 1)
    const text = cell(cells, 'question');
    const explanation = cell(cells, 'explanation');
    const { options, correctRaw, index } = readOptions(cells, cell);

    let error = null;
    if (!text) error = 'Question is empty';
    else if (text.length > limits.TEXT) error = `Question is over ${limits.TEXT} characters`;
    else if (options.length < limits.MIN_OPTIONS) error = `Needs at least ${limits.MIN_OPTIONS} options`;
    else if (options.some((o) => o.length > limits.OPTION)) error = `An option is over ${limits.OPTION} characters`;
    else if (new Set(options.map(norm)).size !== options.length) error = 'Two options are the same';
    else if (!correctRaw) error = 'Correct answer is empty';
    else if (index === -1) error = `Correct answer "${correctRaw}" doesn't match an option`;
    else if (explanation.length > limits.EXPLANATION) error = `Explanation is over ${limits.EXPLANATION} characters`;

    return { line, text, error, question: error ? null : { text, options, correct: index, explanation } };
  });
  return { items, missingColumns: [] };
}

// Template for the quiz builder: the admin columns minus category and difficulty
export function quizTemplateCSV() {
  const header = ['question', 'option_a', 'option_b', 'option_c', 'option_d', 'option_e', 'option_f', 'correct', 'explanation'];
  const rows = [
    header,
    ['What is the capital of Japan?', 'Seoul', 'Tokyo', 'Beijing', 'Bangkok', '', '', 'B', 'Tokyo has been the capital since 1868.'],
    ['Find $\\lim_{x \\to 0} \\frac{\\sin x}{x}$', '$0$', '$1$', '$\\infty$', 'Does not exist', '', '', 'B', 'A standard limit.'],
    ['How many legs does a spider have?', '6', '8', '10', '', '', '', '8', ''],
    ['Which is the largest ocean?', 'Atlantic', 'Indian', 'Pacific', 'Arctic', '', '', 'C', ''],
  ];
  return BOM + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

// A quiz from the builder, in the same columns, so it can be edited in a spreadsheet
// and imported again (the correct answer is written as its letter)
export function quizCSV(questions) {
  const header = ['question', 'option_a', 'option_b', 'option_c', 'option_d', 'option_e', 'option_f', 'correct', 'explanation'];
  const rows = questions.map((q) => [
    q.text, ...LETTERS.map((_, i) => q.options[i] ?? ''), LETTERS[q.correct] || '', q.explanation || '',
  ]);
  return BOM + [header, ...rows].map((r) => r.map((v) => csvCell(safeText(String(v ?? '')))).join(',')).join('\r\n') + '\r\n';
}
