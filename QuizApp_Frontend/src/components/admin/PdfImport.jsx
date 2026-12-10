import { useCallback, useEffect, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { MathField, MathText } from '../math';
import { uploadFigure } from '../../api/figures';
import { textInBox, parseQuestion } from '../../utils/pdfText';
import { drawingBoxes, detectQuestions } from '../../utils/pdfDetect';
import { preparePage, FORMULA_PLACEHOLDER } from '../../utils/pdfMath';
import { OPTION_LETTERS } from '../../utils/quiz';
import { Icon, ConfirmDialog } from '../ui';
import '../../styles/PdfImport.css';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const MAX_PDF_BYTES = 40 * 1024 * 1024;
const CROP_SCALE = 3;          // figures are cut from the page drawn at 3x (about 216 dpi)
const MIN_BOX = 0.01;          // ignore clicks and tiny drags (fraction of the page)
const DIFFICULTIES = ['easy', 'medium', 'hard'];
const MAX_OPTIONS = 6;

let nextKey = 1;
const blankDraft = (difficulty = 'medium') => ({
  key: nextKey++,
  text: '',
  options: ['', '', '', ''],
  correct: -1,
  explanation: '',
  difficulty,
  textBox: null,   // { page, x, y, w, h } in page fractions
  figure: null,    // { page, x, y, w, h, blob, url }
});

// Why a draft can't be imported yet, or null when it's ready
function problemOf(d) {
  const options = d.options.map((o) => o.trim()).filter(Boolean);
  if (!d.text.trim()) return 'No question text';
  if (options.length < 2) return 'Needs at least two options';
  if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) return 'Two options are the same';
  if (d.correct < 0 || !d.options[d.correct]?.trim()) return 'Pick the correct answer';
  if ([d.text, ...d.options].some((t) => t.includes(FORMULA_PLACEHOLDER))) return `Type the formula that was a picture, in place of ${FORMULA_PLACEHOLDER}`;
  return null;
}
const inBox = (it, b) => {
  const cx = it.x + it.w / 2, cy = it.y + it.h / 2;
  return cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h;
};
const isEmpty = (d) => !d.text.trim() && d.options.every((o) => !o.trim()) && !d.figure;

// Cut a box out of a drawn page, trim the white margin around the drawing, and
// return it as a PNG
async function cropFigure(canvas, box) {
  const sx = Math.round(box.x * canvas.width);
  const sy = Math.round(box.y * canvas.height);
  const sw = Math.max(1, Math.round(box.w * canvas.width));
  const sh = Math.max(1, Math.round(box.h * canvas.height));
  const pixels = canvas.getContext('2d').getImageData(sx, sy, sw, sh).data;

  // Bounds of anything darker than near-white
  let top = sh, left = sw, bottom = -1, right = -1;
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const i = (y * sw + x) * 4;
      if (pixels[i] < 235 || pixels[i + 1] < 235 || pixels[i + 2] < 235) {
        if (y < top) top = y;
        if (y > bottom) bottom = y;
        if (x < left) left = x;
        if (x > right) right = x;
      }
    }
  }
  if (bottom < 0) return null; // nothing but white paper
  const pad = 12;
  left = Math.max(0, left - pad); top = Math.max(0, top - pad);
  right = Math.min(sw - 1, right + pad); bottom = Math.min(sh - 1, bottom + pad);

  const out = document.createElement('canvas');
  out.width = right - left + 1;
  out.height = bottom - top + 1;
  out.getContext('2d').drawImage(canvas, sx + left, sy + top, out.width, out.height, 0, 0, out.width, out.height);
  return new Promise((resolve) => out.toBlob(resolve, 'image/png'));
}

// Import questions from a PDF: draw a box around a question to read its text and
// options, and a box around its figure to cut the figure out. Each question is
// checked and corrected on the right before anything is saved.
// onSave receives the finished questions (figures already uploaded, `image` = id)
// and { fileName }.
// Options for other places than the admin question bank:
//   withDifficulty: show the easy / medium / hard choice (questions in a category have one)
//   check(question): that place's own rules, as a reason the question can't be used, or null
//   limit: how many more questions fit (the rest are left out)
export default function PdfImport({ title = 'Import questions from a PDF', onSave, onClose, withDifficulty = true, check, limit = Infinity }) {
  const [file, setFile] = useState(null);       // { name, doc, task }
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(false);
  const [pageNo, setPageNo] = useState(1);
  const [tool, setTool] = useState('text');     // 'text' | 'figure'
  const [drafts, setDrafts] = useState(() => [blankDraft()]);
  const [active, setActive] = useState(0);
  const [drawing, setDrawing] = useState(null); // box being dragged, for drawing it
  const drag = useRef(null);                     // the same, read by the pointer handlers
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(null);   // progress text while saving
  const [detecting, setDetecting] = useState(null); // progress text while detecting
  const [summary, setSummary] = useState('');   // what detection found
  const [saveError, setSaveError] = useState('');
  const [confirmClose, setConfirmClose] = useState(false);
  const [pageWidth, setPageWidth] = useState(0);
  const [pageRatio, setPageRatio] = useState(1.414);

  const paneRef = useRef(null);
  const canvasRef = useRef(null);
  const overlayRef = useRef(null);
  const inputRef = useRef(null);
  const textCache = useRef(new Map());   // page number -> { items, drawings }
  const hiRes = useRef(null);            // { page, canvas } at CROP_SCALE
  const renderTask = useRef(null);
  const urls = useRef(new Set());        // object URLs to free on close
  const uploadedIds = useRef(new Map()); // figure URL -> figure id once uploaded

  const draft = drafts[active];
  const numPages = file?.doc.numPages || 0;

  useEffect(() => () => { urls.current.forEach((u) => URL.revokeObjectURL(u)); }, []);
  useEffect(() => () => { file?.task.destroy(); }, [file]);

  // Fit the page to the width of its pane
  useEffect(() => {
    const pane = paneRef.current;
    if (!pane) return;
    const ro = new ResizeObserver(() => setPageWidth(Math.max(200, pane.clientWidth - 48)));
    ro.observe(pane);
    return () => ro.disconnect();
  }, [file]);

  // Draw the current page
  useEffect(() => {
    if (!file || !pageWidth) return;
    let cancelled = false;
    (async () => {
      const page = await file.doc.getPage(pageNo);
      if (cancelled) return;
      const base = page.getViewport({ scale: 1 });
      setPageRatio(base.height / base.width);
      const dpr = window.devicePixelRatio || 1;
      const viewport = page.getViewport({ scale: (pageWidth / base.width) * dpr });
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      renderTask.current?.cancel();
      const task = page.render({ canvasContext: canvas.getContext('2d'), viewport });
      renderTask.current = task;
      try { await task.promise; } catch { /* replaced by a newer render */ }
    })();
    return () => { cancelled = true; };
  }, [file, pageNo, pageWidth]);

  const openPdf = async (f) => {
    setLoadError('');
    if (!f) return;
    if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) return setLoadError('Choose a PDF file.');
    if (f.size > MAX_PDF_BYTES) return setLoadError('That PDF is over 40 MB. Split it into smaller files.');
    setLoading(true);
    try {
      const task = pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()), isEvalSupported: false });
      const doc = await task.promise;
      textCache.current.clear();
      hiRes.current = null;
      setFile({ name: f.name, doc, task });
      setPageNo(1);
    } catch (err) {
      setLoadError(err?.name === 'PasswordException'
        ? 'That PDF is password protected. Remove the password and try again.'
        : "Couldn't open that PDF. It may be damaged.");
    } finally {
      setLoading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  // Text items of a page, as page fractions
  // A page's text items and drawings, as page fractions, with its fractions and
  // roots rebuilt as LaTeX and pictures of formulas marked
  const pageData = useCallback(async (n) => {
    if (textCache.current.has(n)) return textCache.current.get(n);
    const page = await file.doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items = content.items.filter((it) => 'str' in it).map((it) => {
      const [x, baseline] = vp.convertToViewportPoint(it.transform[4], it.transform[5]);
      const h = Math.hypot(it.transform[2], it.transform[3]) || it.height || 10;
      return { str: it.str, x: x / vp.width, y: (baseline - h) / vp.height, w: it.width / vp.width, h: h / vp.height };
    });
    const data = preparePage(items, drawingBoxes(await page.getOperatorList(), vp, pdfjs.OPS));
    textCache.current.set(n, data);
    return data;
  }, [file]);

  // The current page drawn large, for cutting figures out sharply
  const pageCanvas = useCallback(async (n) => {
    if (hiRes.current?.page === n) return hiRes.current.canvas;
    const page = await file.doc.getPage(n);
    const viewport = page.getViewport({ scale: CROP_SCALE });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    hiRes.current = { page: n, canvas };
    return canvas;
  }, [file]);

  const update = (patch) => setDrafts((list) => list.map((d, i) => (i === active ? { ...d, ...(typeof patch === 'function' ? patch(d) : patch) } : d)));

  // The question read from a text box. Labels inside the question's figure box
  // ("12 V", "6 Ω") belong to the picture, so they're left out of the text.
  const readQuestion = async (d, textBox, figure) => {
    let { items } = await pageData(textBox.page);
    if (figure?.page === textBox.page) items = items.filter((it) => !inBox(it, figure));
    const raw = textInBox(items, textBox);
    if (!raw) return { patch: { textBox }, found: false };
    const parsed = parseQuestion(raw);
    const options = parsed.options.length ? parsed.options.slice(0, MAX_OPTIONS) : d.options;
    const patch = {
      textBox,
      text: parsed.text || d.text,
      options: options.length < 2 ? [...options, ...Array(2 - options.length).fill('')] : options,
      correct: parsed.correct >= 0 ? parsed.correct : parsed.options.length ? -1 : d.correct,
    };
    // Remember what was read, to tell later whether it has been edited by hand
    patch.read = { text: patch.text, options: patch.options };
    return { patch, found: true, hasOptions: parsed.options.length > 0 };
  };
  // Find every question in the PDF: numbered questions with options, the figure
  // drawn inside each, and the answer key if there is one. Questions found by an
  // earlier run are replaced; ones marked by hand are kept.
  const detect = async () => {
    setNotice('');
    setSummary('');
    try {
      const pages = [];
      const nextFrame = () => new Promise((r) => setTimeout(r, 0));
      for (let n = 1; n <= numPages; n++) {
        await nextFrame(); // let the progress text show
        setDetecting(`Reading page ${n} of ${numPages}…`);
        pages.push({ page: n, ...(await pageData(n)) });
      }
      const { questions, answers, scanned } = detectQuestions(pages);
      if (scanned) return setNotice('This PDF has no text to read: it looks like a scan. Mark the questions by hand: drag a box around each figure, and type the question.');
      if (!questions.length) return setNotice('No numbered questions with options were found (like "1." or "Q1" followed by (A) (B)…). Mark them by hand instead.');

      // An answer key can only be matched by number when the numbers don't repeat
      const byNumber = new Set(questions.map((q) => q.number)).size === questions.length;
      const found = [];
      for (const [k, q] of questions.entries()) {
        const parsed = parseQuestion(q.text);
        let options = parsed.options.slice(0, MAX_OPTIONS);
        if (options.length < 2) options = ['', '', '', ''];
        // Options drawn as pictures are in the figure under their labels: name them by label
        else if (q.figure && options.every((o) => !o.trim())) options = parsed.labels.slice(0, options.length).map((l) => `(${l})`);
        const key = byNumber ? answers.get(q.number) : undefined;
        const correct = key !== undefined && key < options.length ? key : parsed.correct;
        let figure = null;
        if (q.figure) {
          setDetecting(`Cutting out figures (question ${k + 1} of ${questions.length})…`);
          const blob = await cropFigure(await pageCanvas(q.figure.page), q.figure);
          if (blob) {
            const url = URL.createObjectURL(blob);
            urls.current.add(url);
            figure = { ...q.figure, blob, url };
          }
        }
        const d = { ...blankDraft(draft.difficulty), auto: true, text: parsed.text, options, correct, textBox: q.textBox, figure };
        d.read = { text: d.text, options: d.options };
        found.push(d);
      }

      const kept = drafts.filter((d) => !d.auto && !isEmpty(d));
      setDrafts([...kept, ...found]);
      setActive(kept.length);
      setPageNo(found[0].textBox.page);
      setTool('text');
      const figures = found.filter((d) => d.figure).length;
      const answered = found.filter((d) => d.correct >= 0).length;
      setSummary([
        `Found ${found.length} ${found.length === 1 ? 'question' : 'questions'}`,
        figures && `${figures} with ${figures === 1 ? 'a figure' : 'figures'}`,
        answered ? `${answered} with the answer ${answers.size ? 'from the answer key' : 'marked'}` : 'no answers yet: pick each one',
      ].filter(Boolean).join(', ') + '. Check each question against the page; amber ones need something.');
    } catch (err) {
      console.error('[pdf import] detection failed', err);
      setNotice(`Couldn't read this PDF automatically (${err?.message || 'unknown error'}). Mark the questions by hand.`);
    } finally {
      setDetecting(null);
    }
  };

  const untouched = (d) => d.read && d.read.text === d.text && d.read.options.join('\n') === d.options.join('\n');

  const applyBox = async (box) => {
    setNotice('');
    if (tool === 'text') {
      const { patch, found, hasOptions } = await readQuestion(draft, { page: pageNo, ...box }, draft.figure);
      update(patch);
      if (!found) setNotice('No text found in that box. The page may be a scan: type the question on the right instead.');
      else if (!hasOptions) setNotice('Read the question, but no options labelled (A), (B)… were found. Draw a box around the options or type them.');
    } else {
      const blob = await cropFigure(await pageCanvas(pageNo), box);
      if (!blob) return setNotice('That box is empty. Draw it around the figure.');
      const url = URL.createObjectURL(blob);
      urls.current.add(url);
      const figure = { page: pageNo, ...box, blob, url };
      // Read the question again without the figure's labels, unless it was already edited
      const again = draft.textBox && untouched(draft) ? (await readQuestion(draft, draft.textBox, figure)).patch : {};
      if (again.correct === -1) delete again.correct; // keep an answer already picked
      update({ ...again, figure });
    }
  };

  // Drawing a box on the page
  const pointAt = (e) => {
    const r = overlayRef.current.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const onPointerDown = (e) => {
    if (e.button !== 0 || saving || detecting) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    const p = pointAt(e);
    drag.current = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
    setDrawing(drag.current);
  };
  const onPointerMove = (e) => {
    if (!drag.current) return;
    const p = pointAt(e);
    drag.current = { ...drag.current, x1: p.x, y1: p.y };
    setDrawing(drag.current);
  };
  const onPointerUp = (e) => {
    if (!drag.current) return;
    const p = pointAt(e);
    const d = { ...drag.current, x1: p.x, y1: p.y };
    drag.current = null;
    const box = {
      x: Math.min(d.x0, d.x1), y: Math.min(d.y0, d.y1),
      w: Math.abs(d.x1 - d.x0), h: Math.abs(d.y1 - d.y0),
    };
    setDrawing(null);
    if (box.w > MIN_BOX && box.h > MIN_BOX) applyBox(box).catch(() => setNotice("Couldn't read that part of the page."));
  };

  const goTo = (i) => {
    setActive(i);
    setNotice('');
    const d = drafts[i];
    const page = d.textBox?.page || d.figure?.page;
    if (page) setPageNo(page);
    setTool('text');
  };
  const addDraft = () => {
    setDrafts((list) => [...list, blankDraft(draft.difficulty)]);
    setActive(drafts.length);
    setTool('text');
    setNotice('');
  };
  const removeDraft = () => {
    if (drafts.length === 1) { setDrafts([blankDraft(draft.difficulty)]); return; }
    setDrafts((list) => list.filter((_, i) => i !== active));
    setActive((i) => Math.max(0, i - 1));
  };

  const setOption = (i, value) => update((d) => ({ options: d.options.map((o, j) => (j === i ? value : o)) }));
  const removeOption = (i) => update((d) => ({
    options: d.options.filter((_, j) => j !== i),
    correct: d.correct === i ? -1 : d.correct > i ? d.correct - 1 : d.correct,
  }));

  const problemFor = (d) => problemOf(d) || check?.(d) || null;
  const allReady = drafts.filter((d) => !problemFor(d));
  const ready = allReady.slice(0, Math.max(0, limit));
  const overLimit = allReady.length - ready.length;
  const unfinished = drafts.filter((d) => problemFor(d) && !isEmpty(d)).length;

  const save = async () => {
    setSaveError('');
    try {
      const out = [];
      const withFigures = ready.filter((d) => d.figure).length;
      let uploaded = 0;
      for (const d of ready) {
        let image = d.figure ? uploadedIds.current.get(d.figure.url) || '' : '';
        if (d.figure && !image) {
          setSaving(`Uploading figures ${uploaded + 1} of ${withFigures}…`);
          image = await uploadFigure(d.figure.blob);
          // Remember it, so trying again after a failed save doesn't upload it twice
          uploadedIds.current.set(d.figure.url, image);
        }
        if (d.figure) uploaded++;
        const options = d.options.map((o) => o.trim());
        const correctAnswer = options[d.correct];
        const kept = options.filter(Boolean);
        out.push({ text: d.text.trim(), options: kept, correctAnswer, explanation: d.explanation.trim(), difficulty: d.difficulty, image });
      }
      setSaving(`Saving ${out.length} ${out.length === 1 ? 'question' : 'questions'}…`);
      await onSave(out, { fileName: file?.name || '' });
    } catch (err) {
      setSaveError(err.message || 'Saving failed. Try again.');
      setSaving(null);
    }
  };

  const requestClose = () => {
    if (saving) return;
    if (drafts.some((d) => !isEmpty(d))) setConfirmClose(true);
    else onClose();
  };

  // Keyboard: T and F switch tools, arrows turn pages (not while typing)
  useEffect(() => {
    const onKey = (e) => {
      if (confirmClose) return;
      if (e.key === 'Escape') return requestClose();
      if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
      if (e.key === 't' || e.key === 'T') setTool('text');
      else if (e.key === 'f' || e.key === 'F') setTool('figure');
      else if (e.key === 'ArrowRight' || e.key === 'PageDown') setPageNo((p) => Math.min(numPages || 1, p + 1));
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') setPageNo((p) => Math.max(1, p - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const boxStyle = (b) => ({ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` });
  const live = drawing && {
    x: Math.min(drawing.x0, drawing.x1), y: Math.min(drawing.y0, drawing.y1),
    w: Math.abs(drawing.x1 - drawing.x0), h: Math.abs(drawing.y1 - drawing.y0),
  };

  return (
    <div className="pi" role="dialog" aria-modal="true" aria-label={title}>
      <header className="pi-head">
        <div className="pi-title">
          <span className="pi-title-icon"><Icon name="file" size={18} /></span>
          <div>
            <h2>{title}</h2>
            <p>{file ? `${file.name} · page ${pageNo} of ${numPages}` : 'Choose a PDF to start'}</p>
          </div>
        </div>
        {file && (
          <div className="pi-tools" role="radiogroup" aria-label="What a box on the page does">
            <button role="radio" aria-checked={tool === 'text'} className={`pi-tool ${tool === 'text' ? 'is-active' : ''}`} onClick={() => setTool('text')} title="Draw a box around a question and its options (T)">
              <Icon name="text" size={15} /> Question text <kbd>T</kbd>
            </button>
            <button role="radio" aria-checked={tool === 'figure'} className={`pi-tool ${tool === 'figure' ? 'is-active' : ''}`} onClick={() => setTool('figure')} title="Draw a box around the question's figure (F)">
              <Icon name="crop" size={15} /> Figure <kbd>F</kbd>
            </button>
          </div>
        )}
        <button className="qz-close" onClick={requestClose} disabled={!!saving} aria-label="Close" title="Close">
          <Icon name="close" size={16} />
        </button>
      </header>

      <div className="pi-body">
        {/* The PDF */}
        <section className="pi-pane" ref={paneRef}>
          {!file ? (
            <label
              className="ad-drop pi-drop"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); openPdf(e.dataTransfer.files?.[0]); }}
            >
              <input ref={inputRef} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => openPdf(e.target.files?.[0])} />
              <span className="ad-drop-icon"><Icon name="file" size={22} /></span>
              <span className="ad-drop-title">{loading ? 'Opening…' : <>Drop a PDF here, or <u>browse</u></>}</span>
              <span className="ad-muted">Question papers, worksheets or books. Nothing is uploaded until you save.</span>
              {loadError && <span className="pi-error">{loadError}</span>}
            </label>
          ) : (
            <>
              <div className="pi-pager">
                <button className="ad-icon-btn" onClick={() => setPageNo((p) => Math.max(1, p - 1))} disabled={pageNo <= 1} aria-label="Previous page">
                  <Icon name="back" size={15} />
                </button>
                <label className="pi-pageno">
                  Page
                  <input
                    className="ad-input"
                    type="number"
                    min={1}
                    max={numPages}
                    value={pageNo}
                    onChange={(e) => setPageNo(Math.min(numPages, Math.max(1, Number(e.target.value) || 1)))}
                  />
                  of {numPages}
                </label>
                <button className="ad-icon-btn" onClick={() => setPageNo((p) => Math.min(numPages, p + 1))} disabled={pageNo >= numPages} aria-label="Next page">
                  <Icon name="arrow" size={15} />
                </button>
                <button className="ad-btn ad-btn-primary pi-detect" onClick={detect} disabled={!!detecting || !!saving}
                  title="Find the numbered questions, their options, figures and answer key">
                  <Icon name="search" size={14} /> {detecting || 'Detect questions'}
                </button>
                <button className="ad-btn ad-btn-ghost pi-other" onClick={() => inputRef.current?.click()} disabled={!!detecting}>Open another PDF</button>
                <input ref={inputRef} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => openPdf(e.target.files?.[0])} />
              </div>
              <div className="pi-page" style={{ width: pageWidth, height: pageWidth * pageRatio }}>
                <canvas ref={canvasRef} className="pi-canvas" />
                <div
                  ref={overlayRef}
                  className={`pi-overlay is-${tool}`}
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onPointerCancel={() => { drag.current = null; setDrawing(null); }}
                >
                  {drafts.map((d, i) => (
                    <span key={d.key}>
                      {d.textBox?.page === pageNo && (
                        <span className={`pi-box is-text ${i === active ? 'is-active' : ''}`} style={boxStyle(d.textBox)}>
                          <span className="pi-box-tag">Q{i + 1}</span>
                        </span>
                      )}
                      {d.figure?.page === pageNo && (
                        <span className={`pi-box is-figure ${i === active ? 'is-active' : ''}`} style={boxStyle(d.figure)}>
                          <span className="pi-box-tag">Q{i + 1} figure</span>
                        </span>
                      )}
                    </span>
                  ))}
                  {live && <span className={`pi-box is-${tool} is-active is-live`} style={boxStyle(live)} />}
                </div>
              </div>
            </>
          )}
        </section>

        {/* The questions */}
        <aside className="pi-side">
          <div className="pi-list" role="tablist" aria-label="Questions">
            {drafts.map((d, i) => {
              const problem = problemFor(d);
              return (
                <button
                  key={d.key}
                  role="tab"
                  aria-selected={i === active}
                  className={`pi-chip ${i === active ? 'is-active' : ''} ${problem ? (isEmpty(d) ? 'is-empty' : 'is-todo') : 'is-ready'}`}
                  onClick={() => goTo(i)}
                  title={problem || 'Ready'}
                >
                  {i + 1}
                </button>
              );
            })}
            <button className="pi-chip is-add" onClick={addDraft} aria-label="Next question" title="Next question">
              <Icon name="plus" size={14} />
            </button>
          </div>

          {/* Outside the scrolling editor, so a result or problem is always in view */}
          {(detecting || summary || notice) && (
            <div className="pi-status" role="status" aria-live="polite">
              {detecting && <p className="pi-hint"><span className="pi-spinner" aria-hidden="true" /> {detecting}</p>}
              {!detecting && summary && <p className="pi-summary"><Icon name="check" size={15} /> {summary}</p>}
              {notice && <p className="pi-notice">{notice}</p>}
            </div>
          )}

          <div className="pi-editor ad-form">
            <div className="pi-editor-head">
              <h3>Question {active + 1}</h3>
              <button className="ad-btn ad-btn-ghost pi-remove" onClick={removeDraft} disabled={!!saving}>
                <Icon name="trash" size={14} /> Remove
              </button>
            </div>

            {!file ? (
              <ol className="pi-steps">
                <li>Open the PDF on the left, then press <strong>Detect questions</strong> to find them all. Or mark them one at a time:</li>
                <li>With <strong>Question text</strong>, drag a box around a question and its options. They fill in here.</li>
                <li>If it has a diagram, switch to <strong>Figure</strong> and drag a box around it.</li>
                <li>Pick the correct answer, fix anything that came out wrong, then press <strong>+</strong> for the next question.</li>
              </ol>
            ) : !draft.textBox && isEmpty(draft) ? (
              <p className="pi-hint"><Icon name="text" size={15} /> Press <strong>Detect questions</strong>, or drag a box around question {active + 1} and its options on the page.</p>
            ) : null}

            {[draft.text, ...draft.options].some((t) => t.includes(FORMULA_PLACEHOLDER)) && (
              <p className="pi-notice">This question has a formula printed as a picture, so it couldn't be read. Look at it on the page and type it in place of <strong>{FORMULA_PLACEHOLDER}</strong>, between $ signs.</p>
            )}

            <div className="ad-field">
              <span id="pi-q-label">Question <small>Maths from a PDF rarely copies cleanly: check it, and write formulas between $ signs</small></span>
              <MathField as="textarea" toolbar className="ad-input" rows={3} value={draft.text}
                onChange={(text) => update({ text })} aria-labelledby="pi-q-label" />
            </div>

            <div className="ad-field">
              <span>Figure</span>
              {draft.figure ? (
                <div className="pi-figure">
                  <img src={draft.figure.url} alt={`Figure for question ${active + 1}`} />
                  <div className="pi-figure-actions">
                    <button className="ad-btn ad-btn-ghost" onClick={() => { setTool('figure'); setPageNo(draft.figure.page); }}>
                      <Icon name="crop" size={14} /> Redraw
                    </button>
                    <button className="ad-btn ad-btn-ghost" onClick={() => update({ figure: null })}>
                      <Icon name="trash" size={14} /> Remove
                    </button>
                  </div>
                </div>
              ) : (
                <button className="pi-figure-empty" onClick={() => setTool('figure')} disabled={!file}>
                  <Icon name="crop" size={15} /> <span>No figure. To add one, switch to <strong>Figure</strong> and drag a box around it.</span>
                </button>
              )}
            </div>

            <fieldset className="ad-field ad-options">
              <legend>Options <small>Select the correct answer</small></legend>
              {draft.options.map((opt, i) => (
                <div key={i} className={`ad-option ${draft.correct === i ? 'is-correct' : ''}`}>
                  <input type="radio" name={`pi-correct-${draft.key}`} checked={draft.correct === i}
                    onChange={() => update({ correct: i })} aria-label={`Option ${OPTION_LETTERS[i]} is the correct answer`} />
                  <span className="pi-letter">{OPTION_LETTERS[i]}</span>
                  <MathField className="ad-input" value={opt} onChange={(v) => setOption(i, v)} aria-label={`Option ${OPTION_LETTERS[i]}`} />
                  <button type="button" className="ad-icon-btn" onClick={() => removeOption(i)} disabled={draft.options.length <= 2} aria-label={`Remove option ${OPTION_LETTERS[i]}`}>
                    <Icon name="close" size={14} />
                  </button>
                </div>
              ))}
              {draft.options.length < MAX_OPTIONS && (
                <button type="button" className="ad-btn ad-btn-ghost ad-add-option" onClick={() => update((d) => ({ options: [...d.options, ''] }))}>
                  <Icon name="plus" size={14} /> Add option
                </button>
              )}
            </fieldset>

            {withDifficulty && <div className="ad-field">
              <span id="pi-diff">Difficulty</span>
              <div className="ad-segmented" role="radiogroup" aria-labelledby="pi-diff">
                {DIFFICULTIES.map((d) => (
                  <button key={d} type="button" role="radio" aria-checked={draft.difficulty === d}
                    className={`ad-seg ad-seg-${d} ${draft.difficulty === d ? 'is-active' : ''}`} onClick={() => update({ difficulty: d })}>
                    {d}
                  </button>
                ))}
              </div>
            </div>}

            <div className="ad-field">
              <span>Explanation <small>Optional</small></span>
              <MathField as="textarea" className="ad-input" rows={2} value={draft.explanation} onChange={(explanation) => update({ explanation })} />
            </div>

            {draft.text && (
              <div className="pi-preview">
                <span>Preview</span>
                <p><MathText text={draft.text} /></p>
              </div>
            )}
          </div>

          <footer className="pi-foot">
            {saveError && <div className="ad-alert">{saveError}</div>}
            <p className="pi-count">
              <strong>{ready.length}</strong> ready
              {unfinished > 0 && <> · <span className="pi-todo">{unfinished} unfinished (left out)</span></>}
              {overLimit > 0 && <> · <span className="pi-todo">{overLimit} more than fit (left out)</span></>}
            </p>
            <div className="pi-foot-btns">
              <button className="ad-btn" onClick={addDraft} disabled={!!saving}><Icon name="plus" size={14} /> Next question</button>
              <button className="ad-btn ad-btn-primary" onClick={save} disabled={!!saving || !!detecting || !ready.length}>
                {saving || `Import ${ready.length || ''} ${ready.length === 1 ? 'question' : 'questions'}`}
              </button>
            </div>
          </footer>
        </aside>
      </div>

      {confirmClose && (
        <ConfirmDialog
          title="Close without importing?"
          message="The questions you've marked out in this PDF will be lost."
          confirmLabel="Close"
          onConfirm={onClose}
          onCancel={() => setConfirmClose(false)}
        />
      )}
    </div>
  );
}
