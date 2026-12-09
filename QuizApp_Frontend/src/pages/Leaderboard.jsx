import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuiz } from '../context/QuizContext';
import { useCategories, useLeaderboard } from '../api/queries';
import AppShell from '../components/layout/AppShell';
import { formatDuration } from '../utils/format';
import { PlayerAvatar } from '../components/leaderboard/PlayerAvatar';
import { Icon, ExportButton, Pagination } from '../components/ui';
import { usePages } from '../hooks/usePages';
import { exportCSV } from '../utils/csv';
import '../styles/Leaderboard.css';

// The board always ranks all time (the API also offers week and month)
const PERIOD = 'all';

export default function Leaderboard() {
  const { user } = useQuiz();
  const navigate = useNavigate();
  const myId = user?._id || user?.id;

  const [category, setCategory] = useState('');
  const [query, setQuery] = useState('');
  // Open on the page holding the player's own rank (again after a category change),
  // and when they press "Find my rank". `found` counts presses, to scroll and flash the row.
  const [jumpPending, setJumpPending] = useState(true);
  const [found, setFound] = useState(0);
  const tableRef = useRef(null);
  const categories = useCategories().data ?? [];

  // While a new category loads, the previous board stays up (dimmed)
  const boardQuery = useLeaderboard({ period: PERIOD, category });
  const board = boardQuery.data ?? null;
  const loading = boardQuery.isPending || boardQuery.isPlaceholderData;
  const error = boardQuery.isError ? boardQuery.error.message : '';

  const players = board?.players || [];
  const me = board?.me;
  const q = query.trim().toLowerCase();
  const rows = players.filter((p) => p.name.toLowerCase().includes(q));
  const meInList = me && players.some((p) => p.userId === me.userId);
  // Pages of the table; a new search or category starts again from page 1
  const pages = usePages(rows, [category, q].join('|'));

  // The page the player's row is on: by position in the list, or the last page,
  // where their row is added under the list when they rank outside it
  const myIndex = me ? players.findIndex((p) => p.userId === me.userId) : -1;
  const myPage = myIndex >= 0 ? Math.floor(myIndex / pages.pageSize) + 1 : Math.max(1, Math.ceil(players.length / pages.pageSize));
  // Applied once the board for this category has loaded and no search hides the row
  if (jumpPending && board && !loading && !q) {
    setJumpPending(false);
    if (me) pages.setPage(myPage);
  }

  const changeCategory = (value) => {
    setCategory(value);
    setJumpPending(true);
  };
  const findMyRank = () => {
    setQuery('');
    setJumpPending(true);
    setFound((n) => n + 1);
  };

  // After "Find my rank": bring the row into view and flash it
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    if (!found) return undefined;
    const start = setTimeout(() => {
      tableRef.current?.querySelector('tr.is-me')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setFlash(true);
    }, 50);
    const stop = setTimeout(() => setFlash(false), 1600);
    return () => { clearTimeout(start); clearTimeout(stop); };
  }, [found]);
  const selectedCategory = categories.find((c) => c._id === category);

  // The board as shown: this category, and the search if there is one
  const exportBoard = () => exportCSV(
    `leaderboard-all-time-${selectedCategory?.name || 'all-categories'}`,
    [
      { header: 'Rank', value: (p) => p.rank },
      { header: 'Player', value: (p) => p.name },
      { header: 'Points', value: (p) => p.points },
      { header: 'Quizzes', value: (p) => p.quizzes },
      { header: 'Categories played', value: (p) => p.categories },
      { header: 'Average score (%)', value: (p) => p.avgScore },
      { header: 'Time on best attempts (seconds)', value: (p) => p.time },
    ],
    rows,
  );

  return (
    <AppShell title="Leaderboard">
      <div className="pg-head">
        <div>
          <h1 className="pg-title">Leaderboard</h1>
          <p className="db-section-sub">
            {selectedCategory ? `${selectedCategory.icon} ${selectedCategory.name} · ` : ''}
            Top players of all time
          </p>
        </div>
        <div className="lb-controls">
          <select className="pg-select" value={category} onChange={(e) => changeCategory(e.target.value)} aria-label="Category">
            <option value="">All categories</option>
            {categories.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
          </select>
          {players.length > 0 && <ExportButton className="db-btn-ghost" count={rows.length} onExport={exportBoard} />}
        </div>
      </div>

      {error && <div className="db-error-msg">{error}</div>}

      {/* Your standing */}
      {!error && board && (
        <section className={`lb-me ${me ? '' : 'is-empty'}`}>
          <PlayerAvatar name={user?.name} size="lb-avatar-lg" />
          {me ? (
            <>
              <div className="lb-me-body">
                <p className="db-eyebrow">Your rank</p>
                <p className="lb-me-rank">
                  {me.rank} <small>of {board.totalPlayers}</small>
                </p>
              </div>
              <dl className="lb-me-stats">
                <div><dt>Points</dt><dd>{me.points.toLocaleString()}</dd></div>
                <div><dt>Quizzes</dt><dd>{me.quizzes}</dd></div>
                <div><dt>Avg. score</dt><dd>{me.avgScore}%</dd></div>
              </dl>
              {me.rank > 1 && players[me.rank - 2] && (
                <p className="lb-me-gap">
                  {players[me.rank - 2].points - me.points + 1} pts to pass {players[me.rank - 2].name.split(' ')[0]}
                </p>
              )}
            </>
          ) : (
            <>
              <div className="lb-me-body">
                <p className="db-eyebrow">Your rank</p>
                <p className="lb-me-text">You're not on the board yet. Finish a quiz to get ranked.</p>
              </div>
              <button className="db-btn-light" onClick={() => navigate('/dashboard')}>
                <Icon name="play" size={14} /> Play now
              </button>
            </>
          )}
        </section>
      )}

      {loading && !board && (
        <div className="db-recent-list">
          {[...Array(5)].map((_, i) => <div key={i} className="db-recent-skeleton" />)}
        </div>
      )}

      {!error && board && players.length === 0 && (
        <section className="db-panel db-empty">
          <span className="db-empty-icon" aria-hidden="true">🏆</span>
          <p className="db-empty-title">No scores yet</p>
          <p className="db-empty-text">Be the first on the board: finish a quiz and you'll appear here.</p>
        </section>
      )}

      {!error && board && players.length > 0 && (
        <div className={loading ? 'lb-stale' : ''}>
          {/* Full table */}
          <section className="db-panel">
            <div className="db-section-header">
              <div>
                <h2 className="db-section-title">Rankings</h2>
                <p className="db-section-sub">
                  {board.totalPlayers} {board.totalPlayers === 1 ? 'player' : 'players'}
                  {board.totalPlayers > players.length && `, top ${players.length} shown`}
                </p>
              </div>
              <div className="db-search db-lb-search lb-search">
                <Icon name="search" size={15} />
                <input
                  type="text"
                  placeholder="Search players..."
                  className="db-search-input"
                  aria-label="Search players"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              {me && (
                <button className="db-btn-ghost lb-find" onClick={findMyRank}>
                  <Icon name="target" size={14} /> Find my rank
                </button>
              )}
            </div>

            <div className={`lb-table-wrap ${flash ? 'is-finding' : ''}`} ref={tableRef}>
              <table className="lb-table">
                <thead>
                  <tr>
                    <th scope="col">Rank</th>
                    <th scope="col">Player</th>
                    <th scope="col" className="lb-num">Points</th>
                    <th scope="col" className="lb-num lb-hide-sm">Quizzes</th>
                    <th scope="col" className="lb-num lb-hide-sm">Avg. score</th>
                    <th scope="col" className="lb-num lb-hide-md">{category ? 'Best time' : 'Topics'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pages.shown.map((p) => (
                    <tr key={p.userId} className={`${p.userId === (me?.userId ?? myId) ? 'is-me' : ''} ${p.rank <= 3 ? `db-lb-${p.rank}` : ''}`}>
                      <td><span className="db-lb-rank">{p.rank}</span></td>
                      <td>
                        <div className="lb-player">
                          <PlayerAvatar name={p.name} size="db-avatar-sm" />
                          <span className="lb-player-name">{p.name}</span>
                          {p.userId === (me?.userId ?? myId) && <span className="lb-you">You</span>}
                        </div>
                      </td>
                      <td className="lb-num lb-pts">{p.points.toLocaleString()}</td>
                      <td className="lb-num lb-hide-sm">{p.quizzes}</td>
                      <td className="lb-num lb-hide-sm">{p.avgScore}%</td>
                      <td className="lb-num lb-hide-md">{category ? formatDuration(p.time) : p.categories}</td>
                    </tr>
                  ))}
                  {/* Keep the user's own row visible when they're outside the top list */}
                  {me && !meInList && !q && pages.page === pages.pageCount && (
                    <>
                      <tr className="lb-gap" aria-hidden="true"><td colSpan={6}>⋯</td></tr>
                      <tr className="is-me">
                        <td><span className="db-lb-rank">{me.rank}</span></td>
                        <td>
                          <div className="lb-player">
                            <PlayerAvatar name={me.name} size="db-avatar-sm" />
                            <span className="lb-player-name">{me.name}</span>
                            <span className="lb-you">You</span>
                          </div>
                        </td>
                        <td className="lb-num lb-pts">{me.points.toLocaleString()}</td>
                        <td className="lb-num lb-hide-sm">{me.quizzes}</td>
                        <td className="lb-num lb-hide-sm">{me.avgScore}%</td>
                        <td className="lb-num lb-hide-md">{category ? formatDuration(me.time) : me.categories}</td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
              {rows.length === 0 && <p className="db-lb-empty">No players match "{query}"</p>}
            </div>
            {rows.length > 0 && <Pagination pages={pages} />}
          </section>
        </div>
      )}

      <p className="lb-rules">
        <Icon name="star" size={14} />
        {category
          ? 'Points are your best score (%) in this category. Ties go to the faster attempt.'
          : 'Points are the sum of your best score (%) in each category, so trying new topics helps more than replaying one. Ties go to the faster player.'}
      </p>
    </AppShell>
  );
}
