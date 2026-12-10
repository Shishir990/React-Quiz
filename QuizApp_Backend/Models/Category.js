const mongoose = require('mongoose');
const { SECONDS_PER_QUESTION, MIN_SECONDS_PER_QUESTION, MAX_SECONDS_PER_QUESTION } = require('../Utils/quizRules');

const categorySchema = new mongoose.Schema({
  name:        { type: String, required: true, unique: true, trim: true },
  description: { type: String, default: '' },
  icon:        { type: String, default: '' },
  // Quiz time: this many seconds for each question in the quiz
  secondsPerQuestion: {
    type: Number, default: SECONDS_PER_QUESTION,
    min: MIN_SECONDS_PER_QUESTION, max: MAX_SECONDS_PER_QUESTION,
  },
  createdBy:   { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

module.exports = mongoose.model('Category', categorySchema);