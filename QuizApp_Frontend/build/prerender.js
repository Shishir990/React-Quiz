// Pre-builds the public pages as real HTML after `vite build`, so search engines and
// link previews get the content without running JavaScript:
//   /                 the landing page
//   /topics           every public quiz topic
//   /topics/<slug>    one topic with its sample questions
// and writes sitemap.xml listing them. The app then starts on top of that HTML as usual.
//
// Topic data comes from the live API (PRERENDER_API_URL, default the production site):
// the build runs before this deploy's API exists. If it can't be reached, the topic
// pages are still served, just built in the browser, and the build carries on.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

const SITE_URL = 'https://quizora.xyz';

// Public pages that aren't pre-built but belong in the sitemap
const STATIC_PAGES = ['/register', '/login', '/contact', '/terms', '/privacy', '/refunds'];

const escapeAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// JSON inside a <script>: "</script>" in the data must not end the tag
const scriptJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c');

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'quizora-build' } });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.json();
}

async function loadTopics(api) {
  try {
    const topics = await getJson(`${api}/api/topics`);
    const details = await Promise.all(topics.map((t) => getJson(`${api}/api/topics/${encodeURIComponent(t.slug)}`)));
    return { topics, details };
  } catch (err) {
    console.warn(`[prerender] topic pages not pre-built (${err.message}). They still work, built in the browser.`);
    return { topics: null, details: [] };
  }
}

// index.html's head is written for the landing page; give other pages their own
function withMeta(html, { title, description, path }) {
  const url = `${SITE_URL}${path}`;
  const set = (re, value) => { html = html.replace(re, (_, a, b) => `${a}${escapeAttr(value)}${b}`); };
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${escapeAttr(title)}</title>`);
  set(/(<meta name="description" content=")[^"]*(")/, description);
  set(/(<link rel="canonical" href=")[^"]*(")/, url);
  set(/(<meta property="og:title" content=")[^"]*(")/, title);
  set(/(<meta property="og:description" content=")[^"]*(")/, description);
  set(/(<meta property="og:url" content=")[^"]*(")/, url);
  set(/(<meta name="twitter:title" content=")[^"]*(")/, title);
  set(/(<meta name="twitter:description" content=")[^"]*(")/, description);
  return html;
}

function breadcrumbJsonLd(trail) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${SITE_URL}${path}` })),
  };
}

function buildPage(shell, { appHtml, path, data, meta, jsonLd, darkThemeCss }) {
  let html = meta ? withMeta(shell, meta) : shell;
  const head = [
    // Same element theme.js installs (it reuses it by id); off in light mode until the app starts
    `<style id="dark-theme">${darkThemeCss}</style>`,
    `<script>if(document.documentElement.dataset.theme==='light')document.getElementById('dark-theme').media='not all'</script>`,
    jsonLd && `<script type="application/ld+json">${scriptJson(jsonLd)}</script>`,
  ].filter(Boolean).join('\n    ');
  html = html.replace('</head>', `    ${head}\n  </head>`);
  const body = `<div id="root">${appHtml}</div>${data !== undefined ? `\n    <script>window.__PRERENDERED__=${scriptJson({ path, data })}</script>` : ''}`;
  if (!html.includes('<div id="root"></div>')) throw new Error('index.html has no empty <div id="root"></div>');
  return html.replace('<div id="root"></div>', body);
}

function writePage(dist, path, html) {
  const dir = path === '/' ? dist : join(dist, ...path.split('/').filter(Boolean));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'index.html'), html);
}

function writeSitemap(dist, paths) {
  const urls = paths.map((p) => `  <url><loc>${SITE_URL}${p}</loc></url>`).join('\n');
  writeFileSync(join(dist, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
}

export async function prerender({ root, dist }) {
  const api = (process.env.PRERENDER_API_URL || SITE_URL).replace(/\/+$/, '');
  const shell = readFileSync(join(dist, 'index.html'), 'utf8');
  const { topics, details } = await loadTopics(api);

  // The app reads saved settings when its modules load; Node has no localStorage
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };

  const server = await createServer({
    root,
    configFile: false,
    plugins: [react()],
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true, hmr: false, ws: false },
    // No error reporting from the build machine
    define: { 'import.meta.env.VITE_SENTRY_DSN': '""' },
  });
  try {
    const { render, darkThemeCss, TOPICS_META, topicMeta } = await server.ssrLoadModule('/src/prerender.jsx');
    const pages = [{ path: '/' }];
    if (topics) {
      pages.push({
        path: '/topics', data: topics, meta: TOPICS_META,
        jsonLd: breadcrumbJsonLd([['Home', '/'], ['Topics', '/topics']]),
      });
      for (const d of details) {
        const path = `/topics/${d.topic.slug}`;
        pages.push({
          path, data: d, meta: topicMeta(d),
          jsonLd: breadcrumbJsonLd([['Home', '/'], ['Topics', '/topics'], [d.topic.name, path]]),
        });
      }
    }
    for (const page of pages) {
      const appHtml = render(page.path, page.data);
      writePage(dist, page.path, buildPage(shell, { ...page, appHtml, darkThemeCss }));
    }
    console.log(`[prerender] built ${pages.length} pages${topics ? '' : ' (landing only)'}`);

    writeSitemap(dist, ['/', '/topics', ...(topics || []).map((t) => `/topics/${t.slug}`), ...STATIC_PAGES]);
  } finally {
    await server.close();
  }
}
