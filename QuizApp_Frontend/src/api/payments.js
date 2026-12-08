// Premium and payments. These throw with the server's message on any failure.
import { apiFetch } from './client';
import { readJson } from './readJson';

async function request(path, options = {}) {
  const res = await apiFetch(path, options);
  const data = await readJson(res);
  if (!res.ok) throw new Error(data.message || `Request failed (${res.status})`);
  return data;
}
const post = (path, body) => request(path, { method: 'POST', body: JSON.stringify(body || {}) });

export const getPlanApi = () => request('/payments/plan');
export const createOrderApi = (plan) => post('/payments/order', { plan });
export const confirmOrderApi = (orderId) => post('/payments/confirm', { orderId });
