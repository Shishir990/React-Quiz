import { queryClient } from './queryClient';
import { readJson } from './readJson';
import { apiFetch } from './client';

// Like authFetch, but throws the server's message when the request fails,
// so admin forms can show exactly what went wrong
const adminFetch = async (url, { body, ...options } = {}) => {
  const response = await apiFetch(url, {
    // Admin data changes constantly; never answer a GET from the browser's
    // HTTP cache (TanStack Query decides when to reuse data instead)
    cache: 'no-store',
    ...options,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await readJson(response);
  if (!response.ok) throw new Error(data.message || `Request failed (${response.status})`);
  // Any admin change (categories, questions, users) can affect other pages,
  // so mark all cached data stale; pages on screen refetch right away.
  if (options.method && options.method !== 'GET') queryClient.invalidateQueries();
  return data;
};

// Overview
export const getAdminStatsApi = () => adminFetch('/admin/stats');

// Users
export const getUsersApi = () => adminFetch('/admin/users');
export const setUserRoleApi = (id, role) => adminFetch(`/admin/users/${id}/role`, { method: 'PATCH', body: { role } });
export const setUserStatusApi = (id, isActive) => adminFetch(`/admin/users/${id}/status`, { method: 'PATCH', body: { isActive } });

// Categories
export const getAdminCategoriesApi = () => adminFetch('/categories');
export const createCategoryApi = (data) => adminFetch('/categories', { method: 'POST', body: data });
export const updateCategoryApi = (id, data) => adminFetch(`/categories/${id}`, { method: 'PUT', body: data });
export const deleteCategoryApi = (id) => adminFetch(`/categories/${id}`, { method: 'DELETE' });

// Questions (includes correct answers, admin only)
export const getQuestionsApi = (category) => adminFetch(category ? `/questions?category=${category}` : '/questions');
export const createQuestionApi = (data) => adminFetch('/questions', { method: 'POST', body: data });
export const updateQuestionApi = (id, data) => adminFetch(`/questions/${id}`, { method: 'PUT', body: data });
export const deleteQuestionApi = (id) => adminFetch(`/questions/${id}`, { method: 'DELETE' });
export const deleteCategoryQuestionsApi = (category) => adminFetch(`/questions?category=${category}`, { method: 'DELETE' });
export const bulkCreateQuestionsApi = (questions) => adminFetch('/questions/bulk', { method: 'POST', body: { questions } });
