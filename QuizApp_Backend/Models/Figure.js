const mongoose = require('mongoose');

// A picture attached to a question: a circuit diagram, graph, free-body diagram...
// Kept in its own collection (not inside the question) so quizzes stay small and the
// browser can cache each picture by its id. Served by GET /api/figures/:id.
const figureSchema = new mongoose.Schema({
  data:        { type: Buffer, required: true },
  contentType: { type: String, required: true, enum: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] },
  size:        { type: Number, required: true },
  owner:       { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
}, { timestamps: true });

module.exports = mongoose.model('Figure', figureSchema);
