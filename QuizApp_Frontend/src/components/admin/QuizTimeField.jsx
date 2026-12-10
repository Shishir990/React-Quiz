import { formatSeconds } from '../../utils/quiz';

const PRESETS = [10, 30, 60, 120, 180];

const toInt = (v) => Math.max(0, parseInt(v, 10) || 0);

// Time per question, as minutes + seconds with a few one-click presets.
// The quiz timer is this times the number of questions in the quiz.
export function QuizTimeField({ value, onChange, questionCount }) {
  const mins = Math.floor(value / 60);
  const secs = value % 60;
  const set = (m, s) => onChange(m * 60 + s);

  return (
    <fieldset className="ad-field ad-time-field">
      <legend>Time per question</legend>
      <div className="ad-time-row">
        <label className="ad-time-part">
          <input
            type="number" inputMode="numeric" className="ad-input" min={0} max={60}
            value={mins} onChange={(e) => set(Math.min(toInt(e.target.value), 60), secs)}
            aria-label="Minutes per question"
          />
          <span>min</span>
        </label>
        <label className="ad-time-part">
          <input
            type="number" inputMode="numeric" className="ad-input" min={0} max={59}
            value={secs} onChange={(e) => set(mins, Math.min(toInt(e.target.value), 59))}
            aria-label="Seconds per question"
          />
          <span>sec</span>
        </label>
        <div className="ad-time-presets" role="group" aria-label="Common times">
          {PRESETS.map((p) => (
            <button
              key={p} type="button"
              className={`ad-time-chip ${value === p ? 'is-active' : ''}`}
              aria-pressed={value === p}
              onClick={() => onChange(p)}
            >
              {formatSeconds(p)}
            </button>
          ))}
        </div>
      </div>
      <p className="ad-time-note">
        {questionCount > 0
          ? <>Whole quiz: <strong>{formatSeconds(questionCount * value)}</strong> for {questionCount} {questionCount === 1 ? 'question' : 'questions'}.</>
          : 'The quiz timer is this time multiplied by the number of questions.'}
      </p>
    </fieldset>
  );
}
