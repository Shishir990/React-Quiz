const mongoose = require('mongoose');

// One Razorpay order. 'paid' means its days have been given, so it can
// only happen once per order (see Controllers/paymentController.js).
const paymentSchema = new mongoose.Schema({
  user:      { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  orderId:   { type: String, required: true, unique: true },
  paymentId: String,
  plan:      { type: String, enum: ['premium', 'pro'], default: 'premium' },
  amount:    { type: Number, required: true }, // in paise
  currency:  { type: String, required: true },
  days:      { type: Number, required: true }, // days of the plan this order buys
  status:    { type: String, enum: ['created', 'paid'], default: 'created' },
  paidAt:    Date,
}, { timestamps: true });

module.exports = mongoose.model('Payment', paymentSchema);
