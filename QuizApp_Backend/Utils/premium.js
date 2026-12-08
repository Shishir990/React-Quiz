// Quizora's paid plans: what they cost and who has them.
// Prices are only ever set here on the server, never taken from the browser.
const CURRENCY = 'INR';
const DAYS = 30;
const PLANS = {
  premium: { amount: 9900 },  // in paise: 9900 = ₹99
  pro:     { amount: 19900 }, // everything in Premium, plus finding and inviting friends
};

// Without Razorpay keys nobody could buy a plan, so nothing is locked
const paymentsEnabled = () => !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);

// Buying Pro extends both dates, so a Pro player always passes isPremium too
// (here and on the live server, which only looks at premiumUntil)
const isPremium = (user) => !!user.premiumUntil && user.premiumUntil > new Date();
const isPro = (user) => !!user.proUntil && user.proUntil > new Date();

module.exports = { CURRENCY, DAYS, PLANS, paymentsEnabled, isPremium, isPro };
