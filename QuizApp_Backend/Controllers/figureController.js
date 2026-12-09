const mongoose = require('mongoose');
const Figure = require('../Models/Figure');
const serverError = require('../Utils/serverError');

// Big enough for a clear diagram; the app shrinks larger pictures before uploading
const MAX_BYTES = 600 * 1024;

// The real type from the file's first bytes, never the name or what the browser claims.
// SVG is not accepted: it can carry scripts.
function sniffImageType(buf) {
  if (buf.length > 8 && buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.length > 6 && buf.toString('ascii', 0, 4) === 'GIF8') return 'image/gif';
  return null;
}

// POST /api/figures { data: "data:image/png;base64,..." } -> { id }
exports.upload = async (req, res) => {
  try {
    const match = /^data:[\w/+.-]+;base64,([A-Za-z0-9+/=\s]+)$/.exec(String(req.body?.data || ''));
    if (!match) return res.status(400).json({ message: 'Send the picture as a base64 data URL.' });
    const buf = Buffer.from(match[1], 'base64');
    if (!buf.length) return res.status(400).json({ message: 'The picture is empty.' });
    if (buf.length > MAX_BYTES) return res.status(413).json({ message: 'Pictures must be under 600 KB.' });
    const contentType = sniffImageType(buf);
    if (!contentType) return res.status(400).json({ message: 'Use a PNG, JPEG, WebP or GIF picture.' });

    const figure = await Figure.create({ data: buf, contentType, size: buf.length, owner: req.user._id });
    res.status(201).json({ id: String(figure._id) });
  } catch (err) {
    serverError(req, res, err);
  }
};

// GET /api/figures/:id: the picture itself. Public, because questions are shown on
// public topic pages and to every player in a live game. A figure never changes
// (editing a question uploads a new one), so it can be cached for good.
exports.get = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: 'Figure not found' });
  try {
    const figure = await Figure.findById(req.params.id).select('data contentType').lean();
    if (!figure) return res.status(404).json({ message: 'Figure not found' });
    res.set({
      'Content-Type': figure.contentType,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Cross-Origin-Resource-Policy': 'same-origin',
    });
    res.removeHeader('Vary');
    res.send(Buffer.from(figure.data.buffer ?? figure.data));
  } catch (err) {
    serverError(req, res, err);
  }
};

// For question validation: '' (no figure) or the id of an existing figure
exports.readFigureId = async (value) => {
  if (value === undefined || value === null || value === '') return { image: '' };
  const id = String(value);
  if (!mongoose.isValidObjectId(id) || !(await Figure.exists({ _id: id }))) return { error: 'That picture is missing. Upload it again.' };
  return { image: id };
};
