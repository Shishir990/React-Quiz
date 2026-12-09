// Search-result title and description of the public topic pages. Used by the pages
// themselves and by the deploy-time build (src/prerender.jsx), so both say the same.
export const TOPICS_META = {
  title: 'Free online quizzes by topic | Quizora',
  description: 'Free timed quizzes on general knowledge, science, history, geography, maths, sports, movies and more. Try sample questions with answers.',
  path: '/topics',
};

export const topicMeta = ({ topic, sample }) => ({
  title: `${topic.name} quiz with answers | Quizora`,
  description: `${topic.description.replace(/[.!?\s]+$/, '')}. Try ${sample.length} free ${topic.name} questions with answers, then take the full ${topic.questionCount}-question timed quiz.`,
  path: `/topics/${topic.slug}`,
});
