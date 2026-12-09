const router = require('express').Router();
const { upload, get } = require('../Controllers/figureController');
const { protect } = require('../Middleware/authMiddleware');
const { figureUploadLimiter } = require('../Middleware/rateLimit');

router.get('/:id', get);
router.post('/', protect, figureUploadLimiter, upload);

module.exports = router;
