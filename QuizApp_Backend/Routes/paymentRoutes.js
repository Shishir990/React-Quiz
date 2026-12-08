const router = require('express').Router();
const { plan, createOrder, confirm } = require('../Controllers/paymentController');
const { protect } = require('../Middleware/authMiddleware');
const { orderLimiter, confirmLimiter } = require('../Middleware/rateLimit');

router.get('/plan', protect, plan);
router.post('/order', orderLimiter, protect, createOrder);
router.post('/confirm', confirmLimiter, protect, confirm);

module.exports = router;
