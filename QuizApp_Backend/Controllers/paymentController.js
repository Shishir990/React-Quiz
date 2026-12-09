const mongoose = require('mongoose');
const Razorpay = require('razorpay');
const connectDB = require('../Config/db');
const Payment = require('../Models/Payment');
const User = require('../Models/Users');
const serverError = require('../Utils/serverError');
const { CURRENCY, DAYS, PLANS, paymentsEnabled, isPremium, isPro } = require('../Utils/premium');

const DAY_MS = 24 * 60 * 60 * 1000;

const razorpay = () => new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

// Razorpay's library rejects with plain objects; turn them into real errors for the log
const asError = (err) => (err instanceof Error ? err
  : new Error(`Razorpay ${err?.statusCode || ''}: ${err?.error?.description || 'request failed'}`));

const unavailable = (res) => res.status(503).json({ message: 'Payments are not available right now.' });

// Gives the plan's days for a captured Razorpay payment. Both the webhook and
// confirm() call this, possibly at once and more than once: only the call that moves
// the order from 'created' to 'paid' adds days. The transaction keeps the two writes
// together, so a crash can't mark an order paid without giving the plan.
async function grantPlan({ id, order_id: orderId, amount, currency }) {
  await mongoose.connection.transaction(async (session) => {
    const payment = await Payment.findOneAndUpdate(
      { orderId, status: 'created', amount, currency },
      { status: 'paid', paymentId: id, paidAt: new Date() },
      { session, returnDocument: 'after' },
    );
    if (!payment) return; // already given, or not one of our orders
    // Buying again early adds to the days left. Pro includes Premium, so it extends both:
    // Premium days already paid for are kept for after Pro ends.
    const extend = (field) => ({ $add: [{ $max: [field, '$$NOW'] }, payment.days * DAY_MS] });
    await User.updateOne(
      { _id: payment.user },
      [{ $set: {
        premiumUntil: extend('$premiumUntil'),
        ...(payment.plan === 'pro' ? { proUntil: extend('$proUntil') } : {}),
      } }],
      { session, updatePipeline: true },
    );
  });
}

// GET /api/payments/plan: the prices, and which plan I have
exports.plan = (req, res) => {
  res.json({
    currency: CURRENCY,
    days: DAYS,
    plans: PLANS,
    amount: PLANS.premium.amount, // for pages opened before Pro existed
    enabled: paymentsEnabled(),
    testMode: (process.env.RAZORPAY_KEY_ID || '').startsWith('rzp_test_'),
    premium: isPremium(req.user),
    premiumUntil: req.user.premiumUntil || null,
    pro: isPro(req.user),
    proUntil: req.user.proUntil || null,
    admin: req.user.role === 'admin', // has every plan's features without paying
  });
};

// POST /api/payments/order { plan: 'premium' | 'pro' }: start a purchase
exports.createOrder = async (req, res) => {
  if (!paymentsEnabled()) return unavailable(res);
  try {
    const plan = req.body?.plan ?? 'premium';
    if (typeof plan !== 'string' || !Object.hasOwn(PLANS, plan)) return res.status(400).json({ message: 'Unknown plan' });
    const { amount } = PLANS[plan];
    const currency = CURRENCY;
    const order = await razorpay().orders.create({ amount, currency });
    await Payment.create({ user: req.user._id, orderId: order.id, plan, amount, currency, days: DAYS });
    res.status(201).json({ orderId: order.id, amount, currency, keyId: process.env.RAZORPAY_KEY_ID });
  } catch (err) {
    serverError(req, res, asError(err));
  }
};

// POST /api/payments/confirm { orderId }: the browser says it paid. Its word isn't
// trusted: we ask Razorpay. This makes the plan start at once; the webhook covers
// players who close the page before it runs.
exports.confirm = async (req, res) => {
  if (!paymentsEnabled()) return unavailable(res);
  try {
    const { orderId } = req.body || {};
    if (typeof orderId !== 'string') return res.status(400).json({ message: 'orderId is required' });
    const payment = await Payment.findOne({ orderId, user: req.user._id });
    if (!payment) return res.status(404).json({ message: 'Order not found' });

    if (payment.status !== 'paid') {
      const { items } = await razorpay().orders.fetchPayments(orderId);
      const captured = items.find((p) => p.status === 'captured');
      if (!captured) return res.json({ paid: false });
      await grantPlan(captured);
    }
    const { status } = await Payment.findOne({ orderId });
    res.json({ paid: status === 'paid' });
  } catch (err) {
    serverError(req, res, asError(err));
  }
};

// POST /api/payments/webhook: called by Razorpay, not by the browser. Mounted in
// server.js before the JSON parser, because the signature covers the exact raw body.
// Any reply other than 2xx makes Razorpay send the event again later.
exports.webhook = async (req, res) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) return unavailable(res);

  let valid = false;
  const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
  try {
    valid = Razorpay.validateWebhookSignature(raw, req.get('x-razorpay-signature') || '', secret);
  } catch { /* missing or malformed signature */ }
  if (!valid) return res.status(400).json({ message: 'Invalid signature' });

  try {
    const event = JSON.parse(raw);
    if (event.event === 'payment.captured') {
      await connectDB();
      await grantPlan(event.payload.payment.entity);
    }
    res.json({ ok: true });
  } catch (err) {
    serverError(req, res, err);
  }
};
