// Quiz rules and helpers shared by the quiz screens, the quiz list and the context

// Default time per question; each category can set its own (category.secondsPerQuestion)
export const SECONDS_PER_QUESTION = 10;
export const MIN_SECONDS_PER_QUESTION = 5;
export const MAX_SECONDS_PER_QUESTION = 3600;

// Letters shown next to answer options
export const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

// "~3 min" for a quiz with this many questions
export function estimateTime(questionCount, secondsPerQuestion = SECONDS_PER_QUESTION) {
  const mins = Math.max(1, Math.round((questionCount * secondsPerQuestion) / 60));
  return `~${mins} min`;
}

// The message to show if this time per question can't be saved, else ''
export function quizTimeError(seconds) {
  if (seconds < MIN_SECONDS_PER_QUESTION) return `Allow at least ${MIN_SECONDS_PER_QUESTION} seconds per question.`;
  if (seconds > MAX_SECONDS_PER_QUESTION) return 'Keep it to 60 minutes per question or less.';
  return '';
}

// 200 -> "3m 20s", 3600 -> "1h", 45 -> "45s"
export function formatSeconds(total) {
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h && `${h}h`, m && `${m}m`, s && `${s}s`].filter(Boolean).join(' ') || '0s';
}

// "easy" / "medium" / "hard" when one level clearly dominates a category, else "mixed"
export function difficultyLabel(difficulty) {
  if (!difficulty) return null;
  const entries = Object.entries(difficulty).filter(([, n]) => n > 0);
  const total = entries.reduce((sum, [, n]) => sum + n, 0);
  if (!total) return null;
  const [level, count] = entries.sort((a, b) => b[1] - a[1])[0];
  if (count / total < 0.6) return 'mixed';
  return level;
}

// What gets sent to the server: the chosen option text for each answered question
export function buildAnswersLog(questions, answers) {
  return Object.keys(answers)
    .map(Number)
    .sort((a, b) => a - b)
    .filter((i) => questions[i])
    .map((i) => ({
      question: questions[i]._id,
      selectedOption: questions[i].options[answers[i]],
    }));
}

// ── A category's state for the player (My Quizzes cards) ──

export const STATUS_TEXT = { progress: 'In progress', done: 'Completed', new: 'Not started', empty: 'Coming soon' };

// Where the player stands with one category:
// 'progress' (a saved quiz to resume), 'done' (played before), 'new' or 'empty' (no questions)
export function quizStatus(cat, { progress, saved }) {
  if (!(cat.questionCount > 0)) return 'empty';
  if (saved[cat._id]) return 'progress';
  if (progress[cat._id]) return 'done';
  return 'new';
}

// Label, value and bar width for a card's progress row
export function progressInfo(cat, status, { progress, saved }) {
  if (status === 'progress') {
    const s = saved[cat._id];
    const total = s.total || cat.questionCount;
    return { label: 'Progress', value: `${s.answered} / ${total}`, pct: total ? (s.answered / total) * 100 : 0 };
  }
  if (status === 'done') {
    const best = progress[cat._id].best;
    return { label: 'Best score', value: `${best}%`, pct: best };
  }
  if (status === 'new') return { label: 'Not started yet', value: `0 / ${cat.questionCount}`, pct: 0 };
  return { label: 'No questions yet', value: '', pct: 0 };
}

export const ACTION_TEXT = { progress: 'Resume', done: 'Play again', new: 'Start quiz', empty: 'Unavailable' };
