import { useState } from 'react';

// Rows per page a player can pick; the first is the default
export const PAGE_SIZES = [10, 20, 50];

// Splits a list into pages for <Pagination>. `resetKey` is anything that
// changes the list (filters, search): when it changes, paging starts again
// from page 1. A list that shrinks under the page shown is clamped to its last page.
export function usePages(items, resetKey = '') {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSizeState] = useState(PAGE_SIZES[0]);

  const [lastKey, setLastKey] = useState(resetKey);
  if (lastKey !== resetKey) {
    setLastKey(resetKey);
    setPage(1);
  }

  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Math.min(page, pageCount);
  const first = (current - 1) * pageSize;
  const shown = items.slice(first, first + pageSize);

  const setPageSize = (size) => {
    setPageSizeState(size);
    setPage(1);
  };

  return { page: current, pageCount, pageSize, first, shown, total: items.length, setPage, setPageSize };
}
