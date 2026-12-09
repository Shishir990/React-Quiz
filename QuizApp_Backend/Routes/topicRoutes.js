// Public: no sign-in, so the topic pages work for search engines and new visitors
const router = require('express').Router();
const { list, get } = require('../Controllers/topicController');
const { topicLimiter } = require('../Middleware/rateLimit');

router.get('/', topicLimiter, list);
router.get('/:slug', topicLimiter, get);

module.exports = router;
