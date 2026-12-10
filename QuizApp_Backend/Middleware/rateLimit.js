const { rateLimit } = require('express-rate-limit');

// Per-IP limits on the endpoints people could abuse: guessing passwords,
// creating accounts in bulk, or spamming reset emails through our mail account.
// The counts live in memory, so on Vercel each running instance keeps its own;
// that still stops scripted bursts. A shared store (e.g. Redis) would make them exact.
const limiter = ({ minutes, max, message, onlyFailures = false, skip }) =>
  rateLimit({
    windowMs: minutes * 60 * 1000,
    limit: max,
    standardHeaders: 'draft-8', // tells clients when they can retry
    legacyHeaders: false,
    skipSuccessfulRequests: onlyFailures,
    ...(skip && { skip }),
    handler: (req, res) => {
      console.warn(`[rate-limit] 429 ${req.method} ${req.originalUrl}`);
      res.status(429).json({ message });
    },
  });

exports.loginLimiter = limiter({
  minutes: 15, max: 10, onlyFailures: true,
  message: 'Too many failed sign-in attempts. Please wait 15 minutes and try again.',
});

exports.changePasswordLimiter = limiter({
  minutes: 15, max: 10, onlyFailures: true,
  message: 'Too many attempts. Please wait 15 minutes and try again.',
});

// Each request emails the new address (and the old one), so keep it tight
exports.emailChangeLimiter = limiter({
  minutes: 60, max: 5,
  message: 'Too many email change requests. Please wait an hour and try again.',
});

exports.registerLimiter = limiter({
  minutes: 60, max: 10,
  message: 'Too many accounts created from this network. Please try again later.',
});

exports.forgotPasswordLimiter = limiter({
  minutes: 60, max: 5,
  message: 'Too many password reset requests. Please wait an hour and try again.',
});

exports.resetPasswordLimiter = limiter({
  minutes: 15, max: 10,
  message: 'Too many attempts. Please wait 15 minutes and try again.',
});

// Refreshes happen about every 15 minutes per open tab; this only stops runaway loops or abuse
exports.refreshLimiter = limiter({
  minutes: 15, max: 60,
  message: 'Too many session refreshes. Please wait a few minutes and try again.',
});

// Player search: generous for typing, but stops anyone listing every account
exports.userSearchLimiter = limiter({
  minutes: 1, max: 60,
  message: 'Too many searches. Please wait a minute and try again.',
});

// Friend requests and game invites each notify another player, so keep spam in check
exports.friendRequestLimiter = limiter({
  minutes: 60, max: 40,
  message: 'Too many friend requests. Please try again later.',
});

exports.inviteLimiter = limiter({
  minutes: 10, max: 30,
  message: 'Too many invites. Please wait a few minutes and try again.',
});

// Each order is created at Razorpay too
exports.orderLimiter = limiter({
  minutes: 15, max: 20,
  message: 'Too many payment attempts. Please wait 15 minutes and try again.',
});

// The Premium page asks a few times per payment
exports.confirmLimiter = limiter({
  minutes: 15, max: 100,
  message: 'Too many requests. Please wait a few minutes.',
});

// The public topic pages need no sign-in; this only stops someone hammering them
exports.topicLimiter = limiter({
  minutes: 1, max: 60,
  message: 'Too many requests. Please wait a minute and try again.',
});

// Question pictures are stored in the database; stop anyone filling it up.
// Admins are trusted: importing an exam paper from a PDF can add dozens at once.
exports.figureUploadLimiter = limiter({
  minutes: 60, max: 60,
  skip: (req) => req.user?.role === 'admin',
  message: 'Too many pictures uploaded. Please wait an hour and try again.',
});
