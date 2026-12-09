import { useState } from 'react';
import { Icon } from './Icon';
import { PAGE_SIZES } from '../../hooks/usePages';
import '../../styles/Pagination.css';

// Page numbers to show: the first, the last, and the current one with its
// neighbours; '…' stands for each run left out. e.g. 1 … 4 5 6 … 12
function pageList(page, count) {
  const keep = new Set([1, count, page - 1, page, page + 1]);
  const pages = [];
  for (let p = 1; p <= count; p++) {
    if (keep.has(p)) pages.push(p);
    else if (pages[pages.length - 1] !== '…') pages.push('…');
  }
  return pages;
}

// Type a page number and press Enter (or leave the box) to go there
function GoToPage({ page, pageCount, onGo }) {
  const [text, setText] = useState('');
  const go = () => {
    const n = Math.round(Number(text));
    if (text && n >= 1 && n <= pageCount && n !== page) onGo(n);
    setText('');
  };
  return (
    <label className="pgn-size">
      Go to
      <input
        className="pgn-goto"
        type="number"
        min={1}
        max={pageCount}
        inputMode="numeric"
        placeholder={String(page)}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && go()}
        onBlur={go}
        aria-label={`Go to page (1 to ${pageCount})`}
      />
    </label>
  );
}

// Footer under a paged list: "Showing 11–20 of 45" (plus any `note`) on the
// left; rows per page and the page buttons on the right.
// `pages` comes from usePages(); `onPage` lets the page also scroll, if it wants.
export function Pagination({ pages, onPage, note }) {
  const { page, pageCount, pageSize, first, shown, total, setPage, setPageSize } = pages;
  const goTo = onPage || setPage;

  return (
    <div className="pgn">
      <p className="pgn-count">
        Showing <b>{total ? first + 1 : 0}–{first + shown.length}</b> of <b>{total}</b>
        {note}
      </p>
      <div className="pgn-right">
        <label className="pgn-size">
          Rows per page
          <select className="pg-select" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}>
            {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        {pageCount > 3 && <GoToPage page={page} pageCount={pageCount} onGo={goTo} />}
        {pageCount > 1 && (
          <nav className="pgn-pages" aria-label="Pages">
            <button className="pgn-page" onClick={() => goTo(page - 1)} disabled={page === 1} aria-label="Previous page">
              <Icon name="back" size={14} />
            </button>
            {pageList(page, pageCount).map((p, i) => (p === '…' ? (
              <span key={`gap${i}`} className="pgn-gap" aria-hidden="true">…</span>
            ) : (
              <button
                key={p}
                className={`pgn-page ${p === page ? 'is-active' : ''}`}
                onClick={() => goTo(p)}
                aria-label={`Page ${p}`}
                aria-current={p === page ? 'page' : undefined}
              >
                {p}
              </button>
            )))}
            <button className="pgn-page" onClick={() => goTo(page + 1)} disabled={page === pageCount} aria-label="Next page">
              <Icon name="arrow" size={14} />
            </button>
          </nav>
        )}
      </div>
    </div>
  );
}
