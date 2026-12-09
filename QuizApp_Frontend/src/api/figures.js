// Question pictures. Stored by the API; a question keeps only the figure's id.
import { apiFetch } from './client';
import { readJson } from './readJson';

export const figureUrl = (id) => `/api/figures/${encodeURIComponent(id)}`;

const MAX_BYTES = 600 * 1024;  // the server's limit
const MAX_SIDE = 1600;         // plenty for a diagram on any screen

const readAsDataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(new Error('Could not read that picture.'));
  reader.readAsDataURL(blob);
});

// Big or huge pictures are scaled down in the browser first. Diagrams stay PNG
// (sharp lines); photos become JPEG if PNG is still too big.
async function shrink(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // transparent diagrams get a white page, as printed
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const toBlob = (type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  let blob = await toBlob('image/png');
  for (const quality of [0.9, 0.8, 0.65]) {
    if (blob && blob.size <= MAX_BYTES) break;
    blob = await toBlob('image/jpeg', quality);
  }
  if (!blob || blob.size > MAX_BYTES) throw new Error('That picture is too large even after shrinking. Crop it and try again.');
  return blob;
}

// Uploads a picture File/Blob and resolves with its figure id
export async function uploadFigure(file) {
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error('Use a PNG, JPEG, WebP or GIF picture.');
  let blob = file;
  if (file.size > MAX_BYTES || file.type !== 'image/gif') {
    // Check the size; GIFs are kept as they are (they may be animated)
    const bitmap = await createImageBitmap(file);
    const tooBig = Math.max(bitmap.width, bitmap.height) > MAX_SIDE;
    bitmap.close?.();
    if (tooBig || file.size > MAX_BYTES) blob = await shrink(file);
  }
  const res = await apiFetch('/figures', { method: 'POST', body: JSON.stringify({ data: await readAsDataUrl(blob) }) });
  const data = await readJson(res);
  if (!res.ok) throw new Error(data.message || `Upload failed (${res.status})`);
  return data.id;
}
