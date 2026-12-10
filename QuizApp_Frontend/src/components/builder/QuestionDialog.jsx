import { useState } from 'react';
import { Icon, Modal } from '../ui';
import { MathField, FigurePicker } from '../math';
import { QUIZ_LIMITS, questionProblem } from '../../utils/userQuiz';
import { OPTION_LETTERS } from '../../utils/quiz';

// Add or edit one question of a quiz being written. Nothing is saved to the server
// here: "Save question" hands the question back to the editor, which saves the quiz.
export default function QuestionDialog({ question, number, isNew, onSave, onClose }) {
  const [q, setQ] = useState(question);
  const [error, setError] = useState('');
  const L = QUIZ_LIMITS;

  const set = (changes) => { setError(''); setQ((x) => ({ ...x, ...changes })); };
  const setOption = (k, value) => set({ options: q.options.map((o, m) => (m === k ? value : o)) });
  const removeOption = (k) => set({
    options: q.options.filter((_, m) => m !== k),
    // Keep the same option marked correct after the list shifts
    correct: q.correct === k ? 0 : q.correct > k ? q.correct - 1 : q.correct,
  });

  const save = (e) => {
    e?.preventDefault();
    const problem = questionProblem(q);
    if (problem) return setError(problem.charAt(0).toUpperCase() + problem.slice(1));
    onSave(q);
  };

  return (
    <Modal
      title={isNew ? `New question · ${number}` : `Edit question ${number}`}
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" className="ad-btn" onClick={onClose}>Cancel</button>
          <button type="button" className="ad-btn ad-btn-primary" onClick={save}>
            <Icon name="check" size={14} /> {isNew ? 'Add question' : 'Save question'}
          </button>
        </>
      }
    >
      <form className="ad-form bd-qd" onSubmit={save} noValidate>
        {error && <div className="ad-alert" role="alert">{error}</div>}

        <div className="ad-field">
          <span>Question</span>
          <MathField
            as="textarea"
            toolbar
            className="bd-input bd-question-text"
            rows={3}
            value={q.text}
            onChange={(text) => set({ text })}
            maxLength={L.TEXT}
            placeholder="Write the question. Maths between $ signs, e.g. $\frac{1}{2}mv^2$"
            aria-label="Question"
          />
        </div>

        <FigurePicker value={q.image} onChange={(image) => set({ image })} />

        <fieldset className="bd-options">
          <legend className="bd-label">Options <span className="bd-optional">pick the correct one with the circle</span></legend>
          {q.options.map((o, k) => (
            <div key={k} className={`bd-option ${q.correct === k ? 'is-correct' : ''}`}>
              <input
                type="radio"
                name="bd-qd-correct"
                checked={q.correct === k}
                onChange={() => set({ correct: k })}
                aria-label={`Option ${OPTION_LETTERS[k]} is correct`}
              />
              <span className="bd-option-letter" aria-hidden="true">{OPTION_LETTERS[k]}</span>
              <MathField
                className="bd-input"
                value={o}
                onChange={(value) => setOption(k, value)}
                maxLength={L.OPTION}
                placeholder={`Option ${OPTION_LETTERS[k]}`}
                aria-label={`Option ${OPTION_LETTERS[k]}`}
              />
              {q.correct === k && <span className="bd-correct-tag">Correct</span>}
              <button
                type="button"
                className="bd-tool"
                onClick={() => removeOption(k)}
                disabled={q.options.length <= L.MIN_OPTIONS}
                aria-label={`Remove option ${OPTION_LETTERS[k]}`}
              >
                <Icon name="x" size={14} />
              </button>
            </div>
          ))}
          {q.options.length < L.MAX_OPTIONS && (
            <button type="button" className="bd-add-option" onClick={() => set({ options: [...q.options, ''] })}>
              <Icon name="plus" size={14} /> Add option
            </button>
          )}
        </fieldset>

        <div className="ad-field">
          <span>Explanation <small>Optional, shown after the answer</small></span>
          <MathField
            className="bd-input"
            value={q.explanation}
            onChange={(explanation) => set({ explanation })}
            maxLength={L.EXPLANATION}
            placeholder="Why is that the answer?"
            aria-label="Explanation"
          />
        </div>
      </form>
    </Modal>
  );
}
