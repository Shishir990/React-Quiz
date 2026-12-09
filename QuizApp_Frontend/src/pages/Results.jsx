import { useState, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMyResults } from '../api/queries';
import AppShell from '../components/layout/AppShell';
import { formatDuration } from '../utils/format';
import { groupByCategory } from '../utils/results';
import '../styles/Results.css';
import { Icon, ExportButton, Pagination } from '../components/ui';
import { usePages } from '../hooks/usePages';
import { exportCSV } from '../utils/csv';

const SORTS = {
  newest: { label: 'Newest first', fn: (a, b) => new Date(b.createdAt) - new Date(a.createdAt) },
  oldest: { label: 'Oldest first', fn: (a, b) => new Date(a.createdAt) - new Date(b.createdAt) },
  highest: { label: 'Highest score', fn: (a, b) => b.percentage - a.percentage },
  lowest: { label: 'Lowest score', fn: (a, b) => a.percentage - b.percentage },
};

// Words a result can be found by: its category, whether it passed, its score and date.
// "physics 80" finds Physics attempts scoring 80%; "dec" finds December's.
function searchText(r) {
  const d = new Date(r.createdAt);
  return [
    r.category?.name || 'deleted category',
    r.passed ? 'passed pass' : 'not passed failed fail',
    `${r.percentage}%`, `${r.score} correct`, `${r.score}/${r.total}`,
    d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' }),
    d.toLocaleDateString(undefined, { month: 'short' }),
  ].join(' ').toLowerCase();
}

// Date filter: how far back to look (days), counted from now
const PERIODS = {
  all: { label: 'All time', days: 0 },
  week: { label: 'Last week', days: 7 },
  month: { label: 'Last month', days: 30 },
  quarter: { label: 'Last 3 months', days: 90 },
};

const startOfPeriod = (days) => Date.now() - days * 24 * 60 * 60 * 1000;

const STATUS = [
  { value: 'all', label: 'All' },
  { value: 'passed', label: 'Passed' },
  { value: 'failed', label: 'Not passed' },
];

export default function Results() {
  const navigate = useNavigate();
  const resultsQuery = useMyResults();
  const results = resultsQuery.data ?? [];
  const loading = resultsQuery.isPending;
  const error = resultsQuery.isError ? resultsQuery.error.message : '';

  // ?category=<id> (e.g. from a quiz card's menu) opens the list already filtered.
  // ?q= is the search typed in the top bar (see TopSearch in AppShell).
  const [params, setParams] = useSearchParams();
  const search = params.get('q') || '';
  const [category, setCategory] = useState(() => params.get('category') || 'all');
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState('newest');
  const [period, setPeriod] = useState('all');
  const historyRef = useRef(null);
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const since = startOfPeriod(PERIODS[period].days);

  const categories = groupByCategory(results).sort((a, b) => b.attempts - a.attempts || b.best - a.best);
  const filtered = results
    .filter((r) => category === 'all' || (r.category?._id || 'unknown') === category)
    .filter((r) => status === 'all' || (status === 'passed' ? r.passed : !r.passed))
    .filter((r) => !PERIODS[period].days || new Date(r.createdAt).getTime() >= since)
    .filter((r) => !words.length || words.every((w) => searchText(r).includes(w)))
    .sort(SORTS[sort].fn);

  // Pages of the filtered list; changing a filter, the sort or the search starts at page 1
  const pages = usePages(filtered, [category, status, sort, period, search].join('|'));
  const goToPage = (p) => {
    pages.setPage(p);
    // Back to the top of the table when it has scrolled out of view
    const top = historyRef.current?.getBoundingClientRect().top;
    if (top < 0) historyRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const passed = results.filter((r) => r.passed).length;
  const totalTime = results.reduce((s, r) => s + (r.timeTaken || 0), 0);
  // Best attempt: highest score, the earlier one on a tie
  const best = results.reduce((b, r) => (!b || r.percentage > b.percentage ? r : b), null);
  const stats = [
    { label: 'Quizzes taken', value: results.length, icon: 'check', tone: 'emerald' },
    {
      label: 'Highest score', value: best ? `${best.percentage}%` : '—', icon: 'trophy', tone: 'rose',
      trend: best ? `${best.total ? `${best.score}/${best.total}` : `${best.score} correct`} · ${best.category?.name || 'Quiz'}` : null,
    },
    { label: 'Pass rate', value: results.length ? `${Math.round((passed / results.length) * 100)}%` : '—', icon: 'star', tone: 'violet', trend: results.length ? `${passed} of ${results.length} passed` : null },
    { label: 'Time spent', value: formatDuration(totalTime), icon: 'clock', tone: 'orange' },
  ];

  // Every result matching the current filters and sort (not only the page shown)
  const exportResults = () => exportCSV('quizapp-results', [
    { header: 'Date', value: (r) => new Date(r.createdAt) },
    { header: 'Category', value: (r) => r.category?.name || 'Deleted category' },
    { header: 'Score (%)', value: (r) => r.percentage },
    { header: 'Marks', value: (r) => r.score },
    { header: 'Total marks', value: (r) => r.total || '' },
    { header: 'Correct answers', value: (r) => r.score },
    { header: 'Total questions', value: (r) => r.total || '' },
    { header: 'Result', value: (r) => (r.passed ? 'Passed' : 'Not passed') },
    { header: 'Time taken (seconds)', value: (r) => r.timeTaken },
  ], filtered);

  const resetFilters = () => {
    if (search) {
      const next = new URLSearchParams(params);
      next.delete('q');
      setParams(next, { replace: true });
    }
    setCategory('all');
    setStatus('all');
    setPeriod('all');
  };

  return (
    <AppShell title="Results">
      <div className="pg-head">
        <div>
          <h1 className="pg-title">Your results</h1>
          <p className="db-section-sub">Every quiz you've finished. Open one to review your answers.</p>
        </div>
        <div className="pg-head-actions">
          {results.length > 0 && <ExportButton className="db-btn-ghost" count={filtered.length} onExport={exportResults} />}
          <button className="db-btn-light" onClick={() => navigate('/dashboard')}>
            <Icon name="play" size={14} /> Take a quiz
          </button>
        </div>
      </div>

      {error && <div className="db-error-msg">{error}</div>}

      {/* Summary */}
      <div className="db-stats rs-stats">
        {stats.map((s, i) => (
          <div key={s.label} className={`db-stat-card tone-${s.tone}`} style={{ animationDelay: `${i * 60}ms` }}>
            <div className="db-stat-icon"><Icon name={s.icon} size={20} /></div>
            <div>
              <p className="db-stat-label">{s.label}</p>
              <p className="db-stat-value">{loading ? '…' : s.value}</p>
              {s.trend && <p className="db-stat-trend" title={s.trend}>{s.trend}</p>}
            </div>
          </div>
        ))}
      </div>

      {loading ? (
        <section className="db-panel">
          <div className="db-recent-list">
            {[...Array(6)].map((_, i) => <div key={i} className="db-recent-skeleton" />)}
          </div>
        </section>
      ) : !error && results.length === 0 ? (
        <section className="db-panel db-empty">
          <span className="db-empty-icon" aria-hidden="true">🚀</span>
          <p className="db-empty-title">No results yet</p>
          <p className="db-empty-text">Finish your first quiz and your scores will show up here.</p>
          <button className="db-btn-light" onClick={() => navigate('/dashboard')}>
            Browse categories <Icon name="arrow" size={15} />
          </button>
        </section>
      ) : !error && (
        <>
          {/* History: the whole width of the page */}
          <section className="db-panel rs-panel" ref={historyRef}>
            <div className="rs-head">
              <h2 className="db-section-title">Quiz history</h2>
              <div className="rs-filters">
                <div className="pg-chips" role="group" aria-label="Filter by result">
                  {STATUS.map((s) => (
                    <button
                      key={s.value}
                      className={`pg-chip ${status === s.value ? 'is-active' : ''}`}
                      aria-pressed={status === s.value}
                      onClick={() => setStatus(s.value)}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
                <div className="rs-selects">
                  <select className="pg-select" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Filter by category">
                    <option value="all">All categories</option>
                    {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                  <select className="pg-select" value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Filter by date">
                    {Object.entries(PERIODS).map(([value, p]) => <option key={value} value={value}>{p.label}</option>)}
                  </select>
                  <select className="pg-select" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort results">
                    {Object.entries(SORTS).map(([value, s]) => <option key={value} value={value}>{s.label}</option>)}
                  </select>
                </div>
              </div>
            </div>

            {filtered.length === 0 ? (
              <div className="db-empty">
                <span className="db-empty-icon" aria-hidden="true">🔍</span>
                <p className="db-empty-title">No results match these filters</p>
                <button className="db-btn-ghost" onClick={resetFilters}>Clear filters</button>
              </div>
            ) : (
              <>
                <div className="rs-table-wrap">
                  <table className="rs-table">
                    <thead>
                      <tr>
                        <th scope="col">Quiz</th>
                        <th scope="col">Result</th>
                        <th scope="col" className="rs-num">Marks</th>
                        <th scope="col" className="rs-num">Correct</th>
                        <th scope="col" className="rs-num">Time</th>
                        <th scope="col" className="rs-date">Date</th>
                        <th scope="col" aria-label="Open" />
                      </tr>
                    </thead>
                    <tbody>
                      {pages.shown.map((r) => (
                        // The whole row opens the result; the quiz name is the link for keyboard users
                        <tr key={r._id} onClick={() => navigate(`/results/${r._id}`)}>
                          <td>
                            <Link to={`/results/${r._id}`} className="rs-quiz" onClick={(e) => e.stopPropagation()}>
                              <span className="rs-quiz-icon" aria-hidden="true">{r.category?.icon || '📝'}</span>
                              {r.category?.name || 'Quiz'}
                            </Link>
                          </td>
                          <td>
                            <span className={`rs-chip ${r.passed ? 'is-pass' : 'is-fail'}`}>
                              <Icon name={r.passed ? 'check' : 'x'} size={12} />
                              {r.passed ? 'Passed' : 'Not passed'}
                            </span>
                          </td>
                          <td className="rs-num rs-strong">{r.total ? `${r.score}/${r.total}` : r.score}</td>
                          <td className="rs-num rs-strong">{r.total ? `${r.score}/${r.total}` : r.score}</td>
                          <td className="rs-num rs-strong">{r.timeTaken != null ? formatDuration(r.timeTaken) : '—'}</td>
                          <td className="rs-date" title={new Date(r.createdAt).toLocaleString()}>
                            <span className="rs-strong">
                              {new Date(r.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
                            </span>
                          </td>
                          <td className="rs-chev-cell" aria-hidden="true"><Icon name="arrow" size={15} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            <Pagination
              pages={pages}
              onPage={goToPage}
              note={<>
                {filtered.length !== results.length && ` (filtered from ${results.length})`}
                {search && <> for “{search}”</>}
              </>}
            />
          </section>
        </>
      )}
    </AppShell>
  );
}
