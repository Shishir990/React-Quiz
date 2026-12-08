// Quizora Premium: what it costs and who has it.
// The price is only ever set here on the server, never taken from the browser.
const PLAN = { amount: 9900, currency: 'INR', days: 30 }; // amount in paise: 9900 = ₹99

// Without Razorpay keys nobody could buy Premium, so nothing is locked
const paymentsEnabled = () => !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);

const isPremium = (user) => !!user.premiumUntil && user.premiumUntil > new Date();

module.exports = { PLAN, paymentsEnabled, isPremium };
