const { paymentsEnabled, isPremium, isPro } = require('../Utils/premium');

// These run after protect()
exports.premiumOnly = (req, res, next) => {
  if (!paymentsEnabled() || isPremium(req.user)) return next();
  res.status(403).json({ message: 'This is a Premium feature.' });
};

exports.proOnly = (req, res, next) => {
  if (!paymentsEnabled() || isPro(req.user)) return next();
  res.status(403).json({ message: 'This is a Pro feature.' });
};
