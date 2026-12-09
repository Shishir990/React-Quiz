import { useEffect } from 'react';

// The address search engines and link previews should use for every page
export const SITE_URL = 'https://quizora.xyz';

export const DEFAULT_DESCRIPTION =
  'Free timed quizzes across many topics, progress that follows you between devices, and live games where you and your friends answer at once.';

// Finds (or adds) a <meta>/<link> tag in <head> and sets one of its attributes
function setHeadTag(selector, create, attr, value) {
  let tag = document.head.querySelector(selector);
  if (!tag) {
    tag = document.createElement(create.tag);
    Object.entries(create.attrs).forEach(([k, v]) => tag.setAttribute(k, v));
    document.head.appendChild(tag);
  }
  tag.setAttribute(attr, value);
}
const setMeta = (key, value, by = 'name') =>
  setHeadTag(`meta[${by}="${key}"]`, { tag: 'meta', attrs: { [by]: key } }, 'content', value);

// Title, description, canonical address and robots rule for a public page.
// index.html holds the same tags for the landing page, so crawlers that don't run
// JavaScript (link previews) still get them; this keeps them right on other pages.
export function usePageMeta({ title, description = DEFAULT_DESCRIPTION, path, noindex = false }) {
  useEffect(() => {
    document.title = title;
    setMeta('description', description);
    setMeta('og:title', title, 'property');
    setMeta('og:description', description, 'property');
    setMeta('twitter:title', title);
    setMeta('twitter:description', description);
    setMeta('robots', noindex ? 'noindex, follow' : 'index, follow');
    if (path) {
      const url = `${SITE_URL}${path}`;
      setHeadTag('link[rel="canonical"]', { tag: 'link', attrs: { rel: 'canonical' } }, 'href', url);
      setMeta('og:url', url, 'property');
    } else {
      // index.html's canonical points at the home page; a page without its own address shouldn't keep it
      document.head.querySelector('link[rel="canonical"]')?.remove();
    }
  }, [title, description, path, noindex]);
}
