const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  name:     { type: String, required: true, trim: true },
  email:    { type: String, required: true, unique: true, lowercase: true },
  // Accounts created with Google have no password (they can add one via "Forgot password")
  password: { type: String, required: function () { return !this.googleId; } },
  // Google's stable account id ("sub"); sparse so password-only accounts don't collide
  googleId: { type: String, unique: true, sparse: true },
  role:     { type: String, enum: ['admin', 'player'], default: 'player' },
  avatar:   { type: String, default: '' },
  isActive: { type: Boolean, default: true },
  // Premium lasts until this moment (only set by a confirmed payment)
  premiumUntil: Date,
  // Pro includes Premium, so this is never later than premiumUntil
  proUntil: Date,
  // Written into every access token; bumping it signs the user out everywhere at once
  tokenVersion: { type: Number, default: 0 },
  // Forgot-password: only a SHA-256 hash of the emailed token is stored.
  // select: false keeps both out of every normal query.
  resetPasswordToken:   { type: String, select: false },
  resetPasswordExpires: { type: Date, select: false },
  // Change of email: the new address only replaces `email` once the link sent to
  // it is opened. Again only a hash of the token is stored.
  pendingEmail:       { type: String, lowercase: true },
  emailChangeToken:   { type: String, select: false },
  emailChangeExpires: { type: Date, select: false },
}, { timestamps: true });

userSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, 10);
});

userSchema.methods.matchPassword = async function (entered) {
  // Google-only accounts have no password to match
  if (!this.password || typeof entered !== 'string') return false;
  return await bcrypt.compare(entered, this.password);
};

module.exports = mongoose.model('User', userSchema);