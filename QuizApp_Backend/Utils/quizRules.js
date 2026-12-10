// Rules shared by starting, saving and submitting a quiz
module.exports = {
  SECONDS_PER_QUESTION: 10,                    // default; each category can set its own
  MIN_SECONDS_PER_QUESTION: 5,
  MAX_SECONDS_PER_QUESTION: 3600,
  MAX_QUESTIONS: 500,
  PASS_MARK: 50,                               // percentage
  MAX_AGE_MS: 7 * 24 * 60 * 60 * 1000,         // unfinished attempts expire after a week
};
