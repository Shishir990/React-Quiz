import { Link, useParams } from 'react-router-dom';
import { useQuiz } from '../context/QuizContext';
import { useTopics, useTopic } from '../api/queries';
import { Icon, Logo } from '../components/ui';
import SiteFooter from '../components/layout/SiteFooter';
import { MathText, QuestionFigure } from '../components/math';
import { usePageMeta } from '../utils/seo';
import { TOPICS_META, topicMeta } from '../utils/topicMeta';
import '../styles/Landing.css';
import '../styles/Topics.css';

// Public topic pages (no sign-in): every quiz category, with a few sample questions.
// They're what search engines find, so each one is also pre-built as plain HTML at
// deploy time (vite.config.js renders the *View components below with real data).

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function TopicsHeader() {
  const { user } = useQuiz();
  const home = user?.role === 'admin' ? '/admin' : '/dashboard';
  return (
    <header className="lp-nav">
      <Link to="/" className="lp-brand" aria-label="Quizora home">
        <Logo size={32} />
        <span className="lp-brand-name">Quizora</span>
      </Link>
      <nav className="lp-nav-links" aria-label="Sections">
        <Link to="/topics">Topics</Link>
        {/* Plain links: the router doesn't scroll to #sections */}
        <a href="/#live">Play live</a>
        <a href="/#pricing">Pricing</a>
      </nav>
      <div className="lp-nav-actions">
        {user ? (
          <Link to={home} className="lp-btn is-primary">Open dashboard <Icon name="arrow" size={15} /></Link>
        ) : (
          <>
            <Link to="/login" className="lp-btn is-ghost">Sign in</Link>
            <Link to="/register" className="lp-btn is-primary">Get started</Link>
          </>
        )}
      </div>
    </header>
  );
}

function TopicsShell({ children }) {
  return (
    <div className="lp">
      <TopicsHeader />
      <main>{children}</main>
      <SiteFooter />
    </div>
  );
}

// Signed in: straight into the quiz. Signed out: make a free account first.
function PlayButton({ topic, large = false }) {
  const { user } = useQuiz();
  return (
    <Link
      to={user ? `/quiz?category=${topic.id}` : '/register'}
      className={`lp-btn is-primary ${large ? 'is-lg' : ''}`}
    >
      <Icon name="play" size={15} /> Take the full {topic.name} quiz, free
    </Link>
  );
}

function TopicCard({ topic }) {
  return (
    <Link to={`/topics/${topic.slug}`} className="tp-card">
      <span className="tp-card-icon" aria-hidden="true">{topic.icon || '📝'}</span>
      <span className="tp-card-body">
        <span className="tp-card-name">{topic.name} quiz</span>
        <span className="tp-card-text">{topic.description}</span>
        <span className="tp-card-meta">{plural(topic.questionCount, 'question')}</span>
      </span>
      <Icon name="arrow" size={16} />
    </Link>
  );
}

function Breadcrumbs({ topic }) {
  return (
    <nav className="tp-crumbs" aria-label="Breadcrumb">
      <Link to="/">Home</Link>
      <span aria-hidden="true">/</span>
      {topic ? <Link to="/topics">Topics</Link> : <span aria-current="page">Topics</span>}
      {topic && <><span aria-hidden="true">/</span><span aria-current="page">{topic.name}</span></>}
    </nav>
  );
}

// ── /topics ──

export function TopicsIndexView({ topics }) {
  return (
    <section className="tp">
      <Breadcrumbs />
      <h1 className="tp-title">Free online quizzes by topic</h1>
      <p className="tp-lead">
        Pick a topic, try a few sample questions with answers, then take the full timed quiz.
        Every quiz is free; your scores, streaks and progress are saved with a free account.
      </p>
      <div className="tp-grid">
        {topics.map((t) => <TopicCard key={t.slug} topic={t} />)}
      </div>
    </section>
  );
}

export function TopicsIndex() {
  const { data: topics, isPending, isError, error } = useTopics();
  usePageMeta(TOPICS_META);
  return (
    <TopicsShell>
      {isPending && <section className="tp"><div className="tp-grid">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="tp-card is-skeleton" />)}</div></section>}
      {isError && <section className="tp"><p className="tp-lead">{error.message}</p></section>}
      {topics && <TopicsIndexView topics={topics} />}
    </TopicsShell>
  );
}

// ── /topics/:slug ──

export function TopicView({ topic, sample, related }) {
  const levels = Object.entries(topic.byDifficulty || {}).filter(([, n]) => n > 0).map(([d]) => d);
  return (
    <article className="tp">
      <Breadcrumbs topic={topic} />
      <header className="tp-head">
        <span className="tp-head-icon" aria-hidden="true">{topic.icon || '📝'}</span>
        <div>
          <h1 className="tp-title">{topic.name} quiz</h1>
          <p className="tp-lead">{topic.description}</p>
          <p className="tp-meta">
            {plural(topic.questionCount, 'question')}
            {levels.length > 0 && <> · {levels.join(', ')}</>}
            {' '}· 10 seconds a question
          </p>
        </div>
      </header>
      <PlayButton topic={topic} large />

      <h2 className="tp-h2">Sample {topic.name} questions with answers</h2>
      <ol className="tp-questions">
        {sample.map((q, i) => (
          <li key={i} className="tp-q">
            <p className="tp-q-text"><span className="tp-q-num">{i + 1}.</span> <MathText text={q.text} /></p>
            <QuestionFigure id={q.image} />
            <ol className="tp-options">
              {q.options.map((o, j) => (
                <li key={j}><span className="tp-letter">{LETTERS[j]}</span><MathText text={o} /></li>
              ))}
            </ol>
            <details className="tp-answer">
              <summary>Show answer</summary>
              <p><strong>Answer:</strong> <MathText text={q.correctAnswer} /></p>
              {q.explanation && <MathText as="p" text={q.explanation} />}
            </details>
          </li>
        ))}
      </ol>

      <div className="tp-cta">
        <div>
          <h2>Ready for all {topic.questionCount}?</h2>
          <p>The full quiz is timed and scored, with a review of every answer. Or host it as a live game and play with friends.</p>
        </div>
        <PlayButton topic={topic} />
      </div>

      {related.length > 0 && (
        <>
          <h2 className="tp-h2">More quizzes</h2>
          <div className="tp-grid">
            {related.map((t) => <TopicCard key={t.slug} topic={t} />)}
          </div>
          <p className="tp-all"><Link to="/topics">See every topic <Icon name="arrow" size={14} /></Link></p>
        </>
      )}
    </article>
  );
}

export function TopicPage() {
  const { slug } = useParams();
  const { data, isPending, isError, error } = useTopic(slug);
  const missing = isError && error.status === 404;
  usePageMeta(data ? topicMeta(data) : {
    title: missing ? 'Topic not found | Quizora' : 'Quiz topics | Quizora',
    noindex: true,
  });
  return (
    <TopicsShell>
      {isPending && <section className="tp"><div className="tp-q is-skeleton" /><div className="tp-q is-skeleton" /></section>}
      {isError && (
        <section className="tp">
          <h1 className="tp-title">{missing ? 'That topic doesn’t exist' : 'Couldn’t load this topic'}</h1>
          <p className="tp-lead">{missing ? 'It may have been renamed.' : error.message}</p>
          <Link to="/topics" className="lp-btn is-primary">See every topic <Icon name="arrow" size={15} /></Link>
        </section>
      )}
      {data && <TopicView {...data} />}
    </TopicsShell>
  );
}
