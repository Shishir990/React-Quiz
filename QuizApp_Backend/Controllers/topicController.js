// Public topic pages (quizora.xyz/topics): each category with a few sample questions,
// so search engines have real pages to index. No sign-in needed, so nothing here may
// reveal more than a handful of questions per category.
const Category = require('../Models/Category');
const Question = require('../Models/Question');
const serverError = require('../Utils/serverError');

// The fixed questions shown on a topic page. Always the same ones, so a page doesn't
// change on every visit and the answers can't be scraped by reloading it.
const SAMPLE_SIZE = 5;
const SAMPLE_MIX = { easy: 2, medium: 2, hard: 1 };
// A category gets a public page once it has a description (admins write it in the
// console; it's also the page's description in search results) and enough questions.
// Test and half-finished categories stay private.
const MIN_QUESTIONS = SAMPLE_SIZE;

// "Science & Nature" -> "science-and-nature"
const slugOf = (name) => name.toLowerCase()
  .replace(/&/g, ' and ')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '');

// The question bank often lists the right answer first. Shuffle the options, the same
// way every time (seeded by the question), so the page is stable but the answer isn't always A.
function stableShuffle(items, seedText) {
  let seed = 0;
  for (const ch of seedText) seed = (Math.imul(seed, 31) + ch.charCodeAt(0)) >>> 0;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Public responses can be kept by Vercel's edge for a while: they're the same for everyone
const cachePublicly = (res) => res.set('Cache-Control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');

// Every public category, with its counts
async function listTopics() {
  const [categories, stats] = await Promise.all([
    Category.find().sort({ name: 1 }).select('name description icon').lean(),
    Question.aggregate([
      { $group: { _id: { category: '$category', difficulty: '$difficulty' }, count: { $sum: 1 } } },
    ]),
  ]);
  const counts = {};
  for (const { _id, count } of stats) {
    const key = String(_id.category);
    counts[key] = counts[key] || { easy: 0, medium: 0, hard: 0 };
    counts[key][_id.difficulty || 'medium'] += count;
  }
  const taken = new Set();
  return categories
    .filter((c) => c.description?.trim())
    .map((c) => {
      const byDifficulty = counts[String(c._id)] || { easy: 0, medium: 0, hard: 0 };
      // Names that differ only in case or punctuation ("JEE-Maths", "JEE maths") would
      // share an address; later ones (by name order) get -2, -3...
      let slug = slugOf(c.name);
      for (let n = 2; taken.has(slug); n++) slug = `${slugOf(c.name)}-${n}`;
      taken.add(slug);
      return {
        id: String(c._id),
        slug,
        name: c.name,
        description: c.description.trim(),
        icon: c.icon || '',
        questionCount: byDifficulty.easy + byDifficulty.medium + byDifficulty.hard,
        byDifficulty,
      };
    })
    .filter((t) => t.slug && t.questionCount >= MIN_QUESTIONS);
}

// GET /api/topics
exports.list = async (req, res) => {
  try {
    cachePublicly(res).json(await listTopics());
  } catch (err) {
    serverError(req, res, err);
  }
};

// GET /api/topics/:slug: the topic, its sample questions with answers, and a few others to try
exports.get = async (req, res) => {
  try {
    const topics = await listTopics();
    const topic = topics.find((t) => t.slug === req.params.slug);
    if (!topic) return res.status(404).json({ message: 'Topic not found' });

    const pick = async (difficulty, n) => (n > 0
      ? Question.find({ category: topic.id, ...(difficulty && { difficulty }) })
        .sort({ createdAt: 1, _id: 1 }).limit(n).select('text options correctAnswer explanation difficulty image').lean()
      : []);
    let sample = (await Promise.all(Object.entries(SAMPLE_MIX).map(([d, n]) => pick(d, n)))).flat();
    // Not enough of some difficulty: top up from the rest
    if (sample.length < SAMPLE_SIZE) {
      const have = sample.map((q) => q._id);
      const more = await Question.find({ category: topic.id, _id: { $nin: have } })
        .sort({ createdAt: 1, _id: 1 }).limit(SAMPLE_SIZE - sample.length)
        .select('text options correctAnswer explanation difficulty image').lean();
      sample = sample.concat(more);
    }

    // Other topics, starting after this one so each page links to different neighbours
    const at = topics.indexOf(topic);
    const related = [...topics.slice(at + 1), ...topics.slice(0, at)].slice(0, 4);

    cachePublicly(res).json({
      topic,
      sample: sample.map(({ text, options, correctAnswer, explanation, difficulty, image }) => ({
        text, options: stableShuffle(options, text), correctAnswer, explanation, difficulty, image: image || '',
      })),
      related,
    });
  } catch (err) {
    serverError(req, res, err);
  }
};
