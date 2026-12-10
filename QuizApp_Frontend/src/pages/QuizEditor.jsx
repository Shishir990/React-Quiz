import { lazy, Suspense, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import AppShell from '../components/layout/AppShell';
import { Icon, Modal, ConfirmDialog, EmptyState } from '../components/ui';
import { queryKeys, useUserQuiz } from '../api/queries';
import { createUserQuizApi, updateUserQuizApi } from '../api/userQuizzes';
import { QUIZ_LIMITS, blankQuestion, editorQuiz, quizPayload, quizProblem, questionProblem } from '../utils/userQuiz';
import { OPTION_LETTERS } from '../utils/quiz';
import { downloadFile, quizCSV } from '../utils/csv';
import ImportCSV from '../components/builder/ImportCSV';
import QuestionDialog from '../components/builder/QuestionDialog';
import { MathText, QuestionFigure } from '../components/math';
import '../styles/Dashboard.css';

// The PDF reader is large: load it only when someone opens it
const PdfImport = lazy(() => import('../components/admin/PdfImport'));
import '../styles/Builder.css';
import '../styles/Quiz.css';
import '../styles/Admin.css';

// Write a new quiz, or edit one (?id=). Laid out like the admin question screen:
// one question at a time (or the whole paper) with a numbered palette; questions are
// added and edited in a dialog, and nothing reaches the server until "Save quiz".
export default function QuizEditor() {
  const [params] = useSearchParams();
  const id = params.get('id');
  const startWithImport = params.get('import') === '1';
  const { data: saved, isPending, error: loadError } = useUserQuiz(id);

  if (id && isPending) {
    return <Frame title="Edit quiz"><div className="db-panel bd-card bd-skeleton bd-skeleton-tall" aria-busy="true" /></Frame>;
  }
  if (id && loadError) {
    return <Frame title="Edit quiz"><div className="db-error-msg" role="alert">{loadError.message}</div></Frame>;
  }
  // Keyed by id so opening another quiz starts from its own saved copy
  const initial = saved ? editorQuiz(saved) : { title: '', description: '', questions: [] };
  return <Editor key={id || 'new'} id={id} initial={initial} startWithImport={startWithImport} />;
}

function Frame({ title, children }) {
  return (
    <AppShell title="Quiz builder">
      <div className="pg-head"><h1 className="pg-title">{title}</h1></div>
      {children}
    </AppShell>
  );
}

// A question nobody has typed into yet
const isBlank = (q) => !q.text.trim() && q.options.every((o) => !o.trim()) && !q.explanation.trim() && !q.image;

// "friday-office_trivia.csv" -> "friday office trivia"
// A question being read from a PDF, checked against the quiz's own rules
const pdfQuestionProblem = (d) => {
  const message = questionProblem({ text: d.text, options: d.options.map((o) => o.trim()).filter(Boolean), explanation: d.explanation });
  return message && message.charAt(0).toUpperCase() + message.slice(1);
};

const titleFromFile = (name) => name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim().slice(0, QUIZ_LIMITS.TITLE);

function Editor({ id, initial, startWithImport }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const L = QUIZ_LIMITS;

  const [form, setForm] = useState(initial);
  const [index, setIndex] = useState(0);
  const [paperView, setPaperView] = useState(false);
  const [showAnswers, setShowAnswers] = useState(true);
  const [importing, setImporting] = useState(startWithImport);
  const [pdfImporting, setPdfImporting] = useState(false);
  // Dialogs: { index } to edit a question, { isNew: true } to add one
  const [editing, setEditing] = useState(null);
  // A new quiz opens on its title and description, unless it starts from a CSV
  const [details, setDetails] = useState(() => (!id && !startWithImport ? { title: '', description: '' } : null));
  const [detailsError, setDetailsError] = useState('');
  const [deleting, setDeleting] = useState(null);
  const [explaining, setExplaining] = useState(null);
  const [leaving, setLeaving] = useState(false);

  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  // Unsaved changes since the quiz was opened
  const [dirty, setDirty] = useState(false);

  const questions = form.questions;
  const total = questions.length;
  const current = Math.min(index, Math.max(total - 1, 0));
  const question = questions[current];
  const full = total >= L.MAX_QUESTIONS;
  const dialogOpen = editing || details || deleting || explaining || leaving || pdfImporting;

  // Warn before closing the tab with unsaved changes
  useEffect(() => {
    if (!dirty) return;
    const onLeave = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onLeave);
    return () => window.removeEventListener('beforeunload', onLeave);
  }, [dirty]);

  // ← / → move between questions (not while a dialog is open or typing)
  useEffect(() => {
    if (paperView || importing || dialogOpen) return;
    const onKey = (e) => {
      if (e.target.closest('input, textarea, select, [contenteditable]')) return;
      if (e.key === 'ArrowRight') setIndex((i) => Math.min(i + 1, total - 1));
      if (e.key === 'ArrowLeft') setIndex((i) => Math.max(i - 1, 0));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [paperView, importing, dialogOpen, total]);

  const update = (fn) => {
    setDirty(true);
    setProblem('');
    setForm(fn);
  };

  const goTo = (i) => {
    setIndex(i);
    if (paperView) document.getElementById(`bd-paper-q-${i}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const addQuestion = () => { if (!full) setEditing({ isNew: true }); };

  const saveQuestion = (q) => {
    if (editing.isNew) {
      update((f) => ({ ...f, questions: [...f.questions, q] }));
      setIndex(total);
    } else {
      update((f) => ({ ...f, questions: f.questions.map((x, j) => (j === editing.index ? q : x)) }));
    }
    setEditing(null);
  };

  const removeQuestion = () => {
    const i = deleting.index;
    update((f) => ({ ...f, questions: f.questions.filter((_, j) => j !== i) }));
    setIndex((x) => Math.max(0, x > i ? x - 1 : Math.min(x, total - 2)));
    setDeleting(null);
  };

  const moveQuestion = (i, by) => {
    update((f) => {
      const list = [...f.questions];
      const [q] = list.splice(i, 1);
      list.splice(i + by, 0, q);
      return { ...f, questions: list };
    });
    setIndex(i + by);
  };

  const openDetails = () => { setDetailsError(''); setDetails({ title: form.title, description: form.description }); };
  const saveDetails = (e) => {
    e?.preventDefault();
    const title = details.title.trim();
    if (!title) return setDetailsError('Give the quiz a title.');
    update((f) => ({ ...f, title, description: details.description.trim() }));
    setDetails(null);
  };

  const importQuestions = (imported, { replace, fileName }) => {
    const added = imported.map((q) => ({ ...q, key: crypto.randomUUID() }));
    update((f) => ({
      ...f,
      // A new quiz without a title is named after the file
      title: f.title.trim() ? f.title : titleFromFile(fileName),
      questions: replace ? added : [...f.questions.filter((q) => !isBlank(q)), ...added],
    }));
    setIndex(replace ? 0 : total);
    setImporting(false);
    setPaperView(false);
    setNotice(`${added.length} ${added.length === 1 ? 'question' : 'questions'} added from ${fileName}. Check them, then save the quiz.`);
  };

  // Questions from a PDF arrive with their figures uploaded and the answer as text
  const importPdfQuestions = (list, { fileName }) => {
    setPdfImporting(false);
    importQuestions(list.map((q) => ({
      text: q.text,
      options: q.options,
      correct: Math.max(0, q.options.indexOf(q.correctAnswer)),
      explanation: q.explanation || '',
      image: q.image || '',
    })), { replace: false, fileName: fileName || 'PDF' });
  };

  const exportQuestions = () => {
    const slug = (form.title.trim() || 'quiz').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'quiz';
    downloadFile(`${slug}.csv`, quizCSV(questions));
  };

  const save = async () => {
    const found = quizProblem(form);
    if (found) {
      if (found.question >= 0) goTo(found.question);
      if (!form.title.trim()) { openDetails(); setDetailsError(found.message); return; }
      setProblem(found.message);
      return;
    }
    setBusy(true);
    try {
      const result = id ? await updateUserQuizApi(id, quizPayload(form)) : await createUserQuizApi(quizPayload(form));
      setDirty(false);
      queryClient.setQueryData(queryKeys.userQuiz(result._id), result);
      queryClient.invalidateQueries({ queryKey: queryKeys.userQuizzes, exact: true });
      navigate('/builder');
    } catch (err) {
      setProblem(err.message);
      setBusy(false);
    }
  };

  const close = () => {
    if (dirty) return setLeaving(true);
    navigate('/builder');
  };

  const progress = total ? Math.round(((current + 1) / total) * 100) : 0;
  const needed = Math.max(0, L.MIN_QUESTIONS - total);

  return (
    <div className="qz-page ad-qv bd-qv">
      <header className="qz-header">
        <div className="qz-header-row">
          <button type="button" className="qz-brand bd-qv-brand" onClick={openDetails} title="Edit title and description">
            <div className="qz-brand-icon bd-qv-icon" aria-hidden="true"><Icon name="edit" size={18} /></div>
            <div className="bd-qv-brand-text">
              <p className="qz-brand-name">{form.title.trim() || 'Untitled quiz'}</p>
              <p className="qz-brand-sub">
                {id ? 'Edit quiz' : 'New quiz'} · {total} {total === 1 ? 'question' : 'questions'}
                {dirty && ' · unsaved changes'}
              </p>
            </div>
          </button>

          <div className="qz-header-actions">
            <button type="button" className="ad-qv-btn" onClick={openDetails} disabled={busy}>
              <Icon name="edit" size={15} /> <span>Details</span>
            </button>
            <button type="button" className="ad-qv-btn" onClick={() => setImporting((v) => !v)} aria-expanded={importing} disabled={busy}>
              <Icon name="box" size={15} /> <span>Import CSV</span>
            </button>
            <button type="button" className="ad-qv-btn" onClick={() => setPdfImporting(true)} disabled={busy || full}
              title={full ? `Up to ${L.MAX_QUESTIONS} questions` : 'Read questions and figures from a PDF'}>
              <Icon name="file" size={15} /> <span>Import PDF</span>
            </button>
            <button type="button" className="ad-qv-btn" onClick={exportQuestions} disabled={busy || !total}>
              <Icon name="download" size={15} /> <span>Download CSV</span>
            </button>
            <button type="button" className="ad-qv-btn is-primary" onClick={save} disabled={busy}>
              <Icon name="check" size={15} /> <span>{busy ? 'Saving…' : 'Save quiz'}</span>
            </button>
            <button type="button" className="qz-close" onClick={close} aria-label="Close the editor" title="Back to your quizzes">
              <Icon name="close" size={16} />
            </button>
          </div>
        </div>

        {!paperView && total > 0 && !importing && (
          <>
            <div className="qz-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label="Position in question list">
              <div className="qz-progress-bar" style={{ width: `${progress}%` }} />
            </div>
            <div className="qz-progress-meta">
              <span>Question {current + 1} of {total}</span>
              <span className="qz-progress-pct">{needed ? `${needed} more to save` : `${total} of ${L.MAX_QUESTIONS} questions`}</span>
            </div>
          </>
        )}
        {paperView && !importing && (
          <div className="qz-progress-meta ad-qv-paper-meta">
            <span>Full question paper · {total} questions</span>
          </div>
        )}
      </header>

      {problem && <div className="ad-alert ad-qv-alert" role="alert">{problem}</div>}
      {notice && !problem && (
        <div className="ad-qv-alert bd-qv-notice" role="status">
          <Icon name="check" size={15} /> <span>{notice}</span>
          <button type="button" className="ad-icon-btn" onClick={() => setNotice('')} aria-label="Dismiss"><Icon name="close" size={14} /></button>
        </div>
      )}

      <div className="qz-layout">
        <main className="qz-body">
          {importing && (
            <ImportCSV
              current={total}
              replaceable={total === 0}
              onImport={importQuestions}
              onClose={() => setImporting(false)}
            />
          )}

          {!importing && total === 0 && (
            <div className="ad-qv-empty">
              <EmptyState icon="✏️" title="No questions yet" text={`Add at least ${L.MIN_QUESTIONS} questions, write them one by one or import a CSV or PDF.`}
                action={
                  <div className="ad-head-actions">
                    <button type="button" className="ad-btn" onClick={() => setImporting(true)}><Icon name="box" size={15} /> Import CSV</button>
                    <button type="button" className="ad-btn" onClick={() => setPdfImporting(true)}><Icon name="file" size={15} /> Import PDF</button>
                    <button type="button" className="ad-btn ad-btn-primary" onClick={addQuestion}><Icon name="plus" size={15} /> Add question</button>
                  </div>
                } />
            </div>
          )}

          {/* One question at a time */}
          {!importing && !paperView && question && (
            <>
              <section className="qz-question" aria-labelledby="bd-qv-text">
                <div className="qz-question-box">
                  <p className="qz-eyebrow">Question {String(current + 1).padStart(2, '0')}</p>
                  <h1 id="bd-qv-text" className="qz-question-text">
                    {question.text.trim() ? <MathText text={question.text} /> : <em className="bd-qv-missing">No question written yet</em>}
                  </h1>
                  <QuestionFigure id={question.image} />
                  {!showAnswers && <p className="qz-hint">{question.options.length} options</p>}
                </div>

                <div className="qz-options" aria-label="Options">
                  {question.options.map((opt, i) => {
                    const correct = showAnswers && i === question.correct;
                    return (
                      <div key={i} className={`qz-option ${correct ? 'is-selected' : ''}`}>
                        <span className="qz-option-letter">{OPTION_LETTERS[i]}</span>
                        {opt.trim() ? <MathText className="qz-option-text" text={opt} /> : <em className="qz-option-text bd-qv-missing">Empty option</em>}
                        {correct && <span className="ad-qv-correct"><Icon name="check" size={16} /> Correct answer</span>}
                      </div>
                    );
                  })}
                </div>
              </section>

              <div className="qz-footer">
                <button type="button" className="qz-prev" onClick={() => setIndex(current - 1)} disabled={current === 0}>
                  <Icon name="back" size={16} /> Previous
                </button>
                <div className="ad-qv-footer-actions">
                  {question.explanation.trim() && (
                    <button type="button" className="ad-qv-tool" onClick={() => setExplaining({ question, number: current + 1 })} aria-label="Show explanation" title="Show explanation">
                      <Icon name="help" size={15} /> <span>Explanation</span>
                    </button>
                  )}
                  <button type="button" className="ad-qv-tool" onClick={() => setEditing({ index: current })} aria-label="Edit question" title="Edit question">
                    <Icon name="edit" size={15} /> <span>Edit</span>
                  </button>
                  <button type="button" className="ad-qv-tool is-danger" onClick={() => setDeleting({ index: current })} aria-label="Delete question" title="Delete question">
                    <Icon name="trash" size={15} /> <span>Delete</span>
                  </button>
                  {current < total - 1 ? (
                    <button type="button" className="qz-next" onClick={() => setIndex(current + 1)}>
                      Next question <Icon name="arrow" size={16} />
                    </button>
                  ) : (
                    <button type="button" className="qz-next" onClick={addQuestion} disabled={full}>
                      <Icon name="plus" size={16} /> Add question
                    </button>
                  )}
                </div>
              </div>
            </>
          )}

          {/* Whole paper at once */}
          {!importing && paperView && total > 0 && (
            <ol className="ad-paper-list ad-qv-paper">
              {questions.map((item, i) => (
                <li key={item.key} id={`bd-paper-q-${i}`} className={`ad-paper-q ${i === current ? 'is-current' : ''}`}>
                  <div className="ad-paper-q-head">
                    <p className="ad-paper-q-text">
                      <span className="ad-paper-q-num">{i + 1}.</span>{' '}
                      {item.text.trim() ? <MathText text={item.text} /> : <em className="bd-qv-missing">No question written yet</em>}
                    </p>
                    <div className="ad-paper-tools">
                      <button type="button" className="ad-qv-tool ad-paper-tool" onClick={() => moveQuestion(i, -1)} disabled={i === 0} aria-label={`Move question ${i + 1} up`} title="Move up">
                        <span className="bd-arrow is-up"><Icon name="chevron" size={14} /></span>
                      </button>
                      <button type="button" className="ad-qv-tool ad-paper-tool" onClick={() => moveQuestion(i, 1)} disabled={i === total - 1} aria-label={`Move question ${i + 1} down`} title="Move down">
                        <span className="bd-arrow"><Icon name="chevron" size={14} /></span>
                      </button>
                      {item.explanation.trim() && (
                        <button type="button" className="ad-qv-tool ad-paper-tool" onClick={() => setExplaining({ question: item, number: i + 1 })} aria-label={`Explanation for question ${i + 1}`} title="Explanation">
                          <Icon name="help" size={14} /> <span>Explanation</span>
                        </button>
                      )}
                      <button type="button" className="ad-qv-tool ad-paper-tool" onClick={() => setEditing({ index: i })} aria-label={`Edit question ${i + 1}`} title="Edit">
                        <Icon name="edit" size={14} /> <span>Edit</span>
                      </button>
                      <button type="button" className="ad-qv-tool ad-paper-tool is-danger" onClick={() => setDeleting({ index: i })} aria-label={`Delete question ${i + 1}`} title="Delete">
                        <Icon name="trash" size={14} /> <span>Delete</span>
                      </button>
                    </div>
                  </div>
                  <QuestionFigure id={item.image} className="is-small" />
                  <ul className="ad-paper-options">
                    {item.options.map((opt, j) => {
                      const correct = showAnswers && j === item.correct;
                      return (
                        <li key={j} className={correct ? 'is-correct' : ''}>
                          <span className="ad-paper-letter">{OPTION_LETTERS[j]}</span>
                          {opt.trim() ? <MathText text={opt} /> : <em className="bd-qv-missing">Empty option</em>}
                          {correct && <Icon name="check" size={14} />}
                        </li>
                      );
                    })}
                  </ul>
                </li>
              ))}
            </ol>
          )}
        </main>

        {/* Palette */}
        <aside className="qz-palette ad-qv-palette" aria-label="Question palette">
          <div className="qz-palette-head">
            <p className="qz-palette-title">Questions</p>
            <span className="qz-palette-count">{total} of {L.MAX_QUESTIONS}</span>
          </div>

          <div className="qz-palette-grid">
            {questions.map((item, i) => (
              <button
                type="button"
                key={item.key}
                className={`qz-palette-btn ${i === current && !importing ? 'is-current' : ''}`}
                onClick={() => { setImporting(false); goTo(i); }}
                aria-label={`Question ${i + 1}`}
                aria-current={i === current ? 'step' : undefined}
                title={item.text}
              >
                {i + 1}
              </button>
            ))}
            <button type="button" className="qz-palette-btn ad-qv-add" onClick={addQuestion} disabled={full} aria-label="Add question" title={full ? `Up to ${L.MAX_QUESTIONS} questions` : 'Add question'}>
              <Icon name="plus" size={16} />
            </button>
          </div>

          <div className="ad-qv-options">
            <label className="ad-switch">
              <input type="checkbox" checked={showAnswers} onChange={(e) => setShowAnswers(e.target.checked)} />
              <span className="ad-switch-track" aria-hidden="true" />
              Show answers
            </label>
          </div>

          <button type="button" className="qz-palette-submit" onClick={() => { setImporting(false); setPaperView((v) => !v); }} disabled={!total}>
            {paperView ? 'View one by one' : 'View full question paper'}
          </button>
        </aside>
      </div>

      {pdfImporting && (
        <Suspense fallback={null}>
          <PdfImport
            title={`Import questions from a PDF into ${form.title.trim() || 'your quiz'}`}
            withDifficulty={false}
            check={pdfQuestionProblem}
            limit={L.MAX_QUESTIONS - questions.filter((q) => !isBlank(q)).length}
            onSave={importPdfQuestions}
            onClose={() => setPdfImporting(false)}
          />
        </Suspense>
      )}

      {editing && (
        <QuestionDialog
          question={editing.isNew ? blankQuestion() : questions[editing.index]}
          number={editing.isNew ? total + 1 : editing.index + 1}
          isNew={!!editing.isNew}
          onSave={saveQuestion}
          onClose={() => setEditing(null)}
        />
      )}

      {details && (
        <Modal
          title="Quiz details"
          onClose={() => setDetails(null)}
          footer={
            <>
              <button type="button" className="ad-btn" onClick={() => setDetails(null)}>Cancel</button>
              <button type="button" className="ad-btn ad-btn-primary" onClick={saveDetails}>Done</button>
            </>
          }
        >
          <form className="ad-form" onSubmit={saveDetails} noValidate>
            {detailsError && <div className="ad-alert" role="alert">{detailsError}</div>}
            <label className="ad-field">
              <span>Title</span>
              <input
                className="ad-input"
                value={details.title}
                onChange={(e) => { setDetailsError(''); setDetails((d) => ({ ...d, title: e.target.value })); }}
                maxLength={L.TITLE}
                placeholder="e.g. Friday office trivia"
              />
            </label>
            <label className="ad-field">
              <span>Description <small>Optional</small></span>
              <textarea
                className="ad-input"
                rows={3}
                value={details.description}
                onChange={(e) => setDetails((d) => ({ ...d, description: e.target.value }))}
                maxLength={L.DESCRIPTION}
                placeholder="What is it about?"
              />
            </label>
          </form>
        </Modal>
      )}

      {explaining && (
        <Modal
          title={`Explanation · Question ${explaining.number}`}
          wide
          onClose={() => setExplaining(null)}
          footer={
            <>
              <button type="button" className="ad-btn" onClick={() => { setEditing({ index: explaining.number - 1 }); setExplaining(null); }}>
                <Icon name="edit" size={14} /> Edit
              </button>
              <button type="button" className="ad-btn ad-btn-primary" onClick={() => setExplaining(null)}>Close</button>
            </>
          }
        >
          <div className="ad-explain-dialog">
            <p className="ad-explain-q"><MathText text={explaining.question.text} /></p>
            <p className="ad-explain-answer">
              <Icon name="check" size={15} /> <span className="ad-explain-label">Correct answer:</span>{' '}
              <MathText text={explaining.question.options[explaining.question.correct] || ''} />
            </p>
            <div className="ad-explain-body"><MathText text={explaining.question.explanation} /></div>
          </div>
        </Modal>
      )}

      {deleting && (
        <ConfirmDialog
          title={`Delete question ${deleting.index + 1}?`}
          message="It's removed from this quiz when you save. Until then, closing the editor without saving keeps it."
          onConfirm={removeQuestion}
          onCancel={() => setDeleting(null)}
        />
      )}

      {leaving && (
        <ConfirmDialog
          title="Leave without saving?"
          message="Your changes to this quiz will be lost."
          confirmLabel="Discard changes"
          onConfirm={() => navigate('/builder')}
          onCancel={() => setLeaving(false)}
        />
      )}
    </div>
  );
}
