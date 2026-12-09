// Public topic pages: no sign-in needed. These throw with the server's message on failure.
import { readJson } from './readJson';

async function request(path) {
  const res = await fetch(`/api${path}`);
  const data = await readJson(res);
  if (!res.ok) {
    const err = new Error(data.message || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const getTopicsApi = () => request('/topics');
export const getTopicApi = (slug) => request(`/topics/${encodeURIComponent(slug)}`);
