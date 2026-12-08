const { paymentsEnabled, isPremium } = require('../Utils/premium');

// Runs after protect()
exports.premiumOnly = (req, res, next) => {
  if (!paymentsEnabled() || isPremium(req.user)) return next();
  res.status(403).json({ message: 'This is a Premium feature.' });
};
