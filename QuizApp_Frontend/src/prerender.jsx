// Deploy-time rendering of the public pages search engines should read: the landing
// page and the topic pages. vite.config.js (build/prerender.js) loads this file in
// Node after the normal build and writes the HTML into dist. The browser never loads it.
/* eslint-disable react-refresh/only-export-components -- runs once in Node, never hot-reloaded */
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router';
import { Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ContextProvider } from './context/QuizContext';
import { queryKeys } from './api/queries';
import Landing from './pages/Landing';
import { TopicsIndex, TopicPage } from './pages/Topics';
import themeCss from './styles/Theme.css?inline';
import softLimeCss from './styles/SoftLime.css?inline';

export { TOPICS_META, topicMeta } from './utils/topicMeta';

// The dark theme's sheet, as theme.js installs it, so pre-built pages are styled
// before the app's JavaScript runs
export const darkThemeCss = `${themeCss}\n${softLimeCss}`;

// The page at `path` as HTML, signed out, with `data` already loaded
export function render(path, data) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  if (path === '/topics') client.setQueryData(queryKeys.topics, data);
  else if (path.startsWith('/topics/')) client.setQueryData(queryKeys.topic(data.topic.slug), data);

  return renderToString(
    <StaticRouter location={path}>
      <QueryClientProvider client={client}>
        <ContextProvider>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/topics" element={<TopicsIndex />} />
            <Route path="/topics/:slug" element={<TopicPage />} />
          </Routes>
        </ContextProvider>
      </QueryClientProvider>
    </StaticRouter>,
  );
}
