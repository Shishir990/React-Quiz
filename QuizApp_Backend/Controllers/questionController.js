const Question = require('../Models/Question');
const Category = require('../Models/Category');
const QuizProgress = require('../Models/QuizProgress');
const mongoose = require('mongoose');
const { SECONDS_PER_QUESTION } = require('../Utils/quizRules');
const serverError = require('../Utils/serverError');
const { readFigureId } = require('./figureController');
const inputError = require('../Utils/inputError');

const DIFFICULTIES = ['easy', 'medium', 'hard'];
const MAX_OPTIONS = 6;
const MAX_BULK = 500;

// Pick and check the editable fields; returns { data } or { error }.
// Pass the set of existing category ids to skip a lookup per question (bulk import).
async function readQuestion(body, categoryIds) {
  const text = String(body.text || '').trim();
  const options = Array.isArray(body.options)
    ? body.options.map((o) => String(o).trim()).filter(Boolean)
    : [];
  const correctAnswer = String(body.correctAnswer || '').trim();
  const explanation = String(body.explanation || '').trim();
  const difficulty = body.difficulty || 'medium';
  const { category } = body;

  if (!text) return { error: 'Question text is required' };
  if (options.length < 2) return { error: 'Add at least two options' };
  if (options.length > MAX_OPTIONS) return { error: `Use at most ${MAX_OPTIONS} options` };
  if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) return { error: 'Options must be different from each other' };
  if (!options.includes(correctAnswer)) return { error: 'The correct answer must be one of the options' };
  if (!DIFFICULTIES.includes(difficulty)) return { error: 'Difficulty must be easy, medium or hard' };
  const categoryOk = mongoose.isValidObjectId(category)
    && (categoryIds ? categoryIds.has(String(category)) : await Category.exists({ _id: category }));
  if (!categoryOk) return { error: 'Choose an existing category' };
  const { image, error } = await readFigureId(body.image);
  if (error) return { error };
  return { data: { text, options, correctAnswer, explanation, difficulty, category, image } };
}

// Admin only: includes the correct answers
exports.getAll = async (req, res) => {
  try {
    const { category } = req.query;
    const filter = {};
    if (category) {
      if (!mongoose.isValidObjectId(category)) return res.status(400).json({ message: 'Invalid category' });
      filter.category = category;
    }
    const questions = await Question.find(filter)
      .populate('category', 'name icon')
      .sort({ createdAt: -1 });
    res.json(questions);
  } catch (err) {
    serverError(req, res, err);
  }
};

exports.create = async (req, res) => {
  try {
    const { data, error } = await readQuestion(req.body);
    if (error) return res.status(400).json({ message: error });
    const question = await Question.create({ ...data, createdBy: req.user._id });
    await question.populate('category', 'name icon');
    res.status(201).json(question);
  } catch (err) {
    inputError(req, res, err);
  }
};

// POST /api/questions/bulk  { questions: [...] }
// Saves every valid question and reports the rest by position, so one bad row
// doesn't block a whole spreadsheet
exports.bulkCreate = async (req, res) => {
  const list = req.body?.questions;
  if (!Array.isArray(list) || list.length === 0) return res.status(400).json({ message: 'Send a list of questions' });
  if (list.length > MAX_BULK) return res.status(400).json({ message: `Import at most ${MAX_BULK} questions at a time` });
  try {
    const categoryIds = new Set((await Category.find().select('_id').lean()).map((c) => String(c._id)));
    const valid = [];
    const errors = [];
    for (let i = 0; i < list.length; i++) {
      const { data, error } = await readQuestion(list[i] || {}, categoryIds);
      if (error) errors.push({ index: i, message: error });
      else valid.push({ ...data, createdBy: req.user._id });
    }
    const created = valid.length ? await Question.insertMany(valid) : [];
    // Send the saved questions back so the admin screen can show them without refetching
    const questions = created.length ? await Question.populate(created, { path: 'category', select: 'name icon' }) : [];
    res.status(created.length ? 201 : 400).json({
      created: created.length,
      questions,
      errors,
      message: created.length ? `${created.length} questions imported` : 'No questions were valid',
    });
  } catch (err) {
    serverError(req, res, err);
  }
};

exports.update = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: 'Question not found' });
  try {
    const { data, error } = await readQuestion(req.body);
    if (error) return res.status(400).json({ message: error });
    const question = await Question.findByIdAndUpdate(req.params.id, data, { returnDocument: 'after', runValidators: true })
      .populate('category', 'name icon');
    if (!question) return res.status(404).json({ message: 'Question not found' });
    res.json(question);
  } catch (err) {
    inputError(req, res, err);
  }
};

exports.remove = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: 'Question not found' });
  try {
    const question = await Question.findByIdAndDelete(req.params.id);
    if (!question) return res.status(404).json({ message: 'Question not found' });
    res.json({ message: 'Question deleted' });
  } catch (err) {
    serverError(req, res, err);
  }
};

// DELETE /api/questions?category=<id>  removes every question in one category.
// The category is required, so this can never empty the whole bank.
exports.removeByCategory = async (req, res) => {
  const { category } = req.query;
  if (!mongoose.isValidObjectId(category)) return res.status(400).json({ message: 'Choose a category' });
  try {
    const { deletedCount } = await Question.deleteMany({ category });
    res.json({ message: `${deletedCount} questions deleted`, deleted: deletedCount });
  } catch (err) {
    serverError(req, res, err);
  }
};

exports.getQuizQuestions = async (req, res) => {
  try {
    const { categoryId } = req.params;
    if (!mongoose.isValidObjectId(categoryId)) {
      return res.status(404).json({ message: 'No questions found for this category' });
    }
    const match = { category: new mongoose.Types.ObjectId(categoryId) };
    // Every question in the category by default; ?limit=N asks for a random N instead
    const limit = parseInt(req.query.limit) > 0
      ? parseInt(req.query.limit)
      : await Question.countDocuments(match);

    // $sample also shuffles, so the order changes from quiz to quiz
    const sampled = await Question.aggregate([
      { $match: match },
      { $sample: { size: Math.max(limit, 1) } },
      // Hide the answer, and the explanation too since it usually gives the answer away;
      // players see explanations afterwards via /api/results/:id
      { $project: { correctAnswer: 0, explanation: 0, createdBy: 0, createdAt: 0, updatedAt: 0, __v: 0 } },
    ]);
    const questions = await Question.populate(sampled, { path: 'category', select: 'name icon' });

    if (!questions.length) {
      return res.status(404).json({ message: 'No questions found for this category' });
    }

    // Open a new attempt with exactly these questions. It replaces any unfinished one
    // in this category: the player chose to start over. Submitting scores against
    // this record, so the client can't pick its own questions or submit twice.
    const attemptId = new mongoose.Types.ObjectId();
    const category = await Category.findById(categoryId).select('secondsPerQuestion').lean();
    const secondsPerQuestion = category?.secondsPerQuestion || SECONDS_PER_QUESTION;
    const totalTime = questions.length * secondsPerQuestion;
    await QuizProgress.updateOne(
      { user: req.user._id, category: match.category },
      {
        $set: {
          attemptId,
          startedAt: new Date(),
          questions: questions.map((q) => q._id),
          answers: {},
          visited: [],
          marked: [],
          index: 0,
          secondsRemaining: totalTime,
          totalTime,
        },
        $unset: { clientSavedAt: '' },
      },
      { upsert: true }
    );

    res.json({ attemptId, count: questions.length, secondsPerQuestion, totalTime, questions });
  } catch (err) {
    serverError(req, res, err);
  }
};
