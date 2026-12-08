import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AppShell from '../components/layout/AppShell';
import { Icon } from '../components/ui';
import { useQuiz } from '../context/QuizContext';
import { usePlan, queryClient, queryKeys } from '../api/queries';
import { createOrderApi, confirmOrderApi } from '../api/payments';
import { openCheckout } from '../utils/razorpay';
import '../styles/Premium.css';

const FREE_FEATURES = [
  'Every quiz and topic',
  'Review of every answer',
  'Leaderboard, streaks and friends',
  'Live games with up to 10 players',
];

const PREMIUM_FEATURES = [
  { icon: 'users', title: '50-player live games', text: 'Room for a whole class or team.' },
  { icon: 'results', title: 'Score trends', text: 'See how you improve over time.' },
  { icon: 'target', title: 'Strengths and weak spots', text: 'By category and difficulty.' },
  { icon: 'download', title: 'CSV export', text: 'Take your results to a spreadsheet.' },
];

const DAY_MS = 24 * 60 * 60 * 1000;
const longDate = (d) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

const CONFIRM_TRIES = 10;
const CONFIRM_GAP_MS = 2000;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

const price = (plan) => (plan.amount / 100).toLocaleString('en-IN', {
  style: 'currency', currency: plan.currency, maximumFractionDigits: plan.amount % 100 ? 2 : 0,
});

// Money can take a few seconds to arrive, so ask more than once
async function waitUntilPaid(orderId, tries) {
  for (let i = 0; i < tries; i++) {
    if (i) await wait(CONFIRM_GAP_MS);
    try {
      if ((await confirmOrderApi(orderId)).paid) return true;
    } catch { /* try again */ }
  }
  return false;
}

export default function Premium() {
  const navigate = useNavigate();
  const { user } = useQuiz();
  const { data: plan, isPending, isError, error } = usePlan();
  const [step, setStep] = useState(''); // '' | 'paying' | 'confirming'
  const [message, setMessage] = useState(null); // { text, isError }

  const buy = async () => {
    setStep('paying');
    setMessage(null);
    try {
      const order = await createOrderApi();
      const success = await openCheckout(order, user);
      setStep('confirming');
      // Closed without success: one check, in case they paid in a UPI app and came back
      const paid = await waitUntilPaid(order.orderId, success ? CONFIRM_TRIES : 1);
      await queryClient.invalidateQueries({ queryKey: queryKeys.plan });
      if (paid) setMessage({ text: 'Payment received. Premium is active!' });
      else if (success) setMessage({ text: 'Your payment is still being confirmed. Premium will start by itself; check back in a few minutes and please don’t pay again.' });
    } catch (err) {
      setMessage({ text: err.message, isError: true });
    } finally {
      setStep('');
    }
  };

  return (
    <AppShell title="Premium">
      <div className="pg-head">
        <div>
          <h1 className="pg-title">Quizora Premium</h1>
          <p className="db-section-sub">Every quiz stays free. Premium adds more on top.</p>
        </div>
      </div>

      {isError && <div className="db-error-msg">{error.message}</div>}
      {isPending && <div className="db-panel pr-loading" aria-busy="true">Loading…</div>}

      {plan && (
        <div className={`pr-plans ${plan.premium ? 'is-owned' : ''}`}>
          {!plan.premium && <section className="db-panel pr-plan pr-free" aria-labelledby="pr-free">
            <h2 id="pr-free" className="pr-name">Free</h2>
            <p className="pr-price">{price({ ...plan, amount: 0 })} <span>forever</span></p>
            <ul className="pr-list">
              {FREE_FEATURES.map((t) => <li key={t}><Icon name="check" size={16} /> {t}</li>)}
            </ul>
            <p className="pr-included">Included with your account</p>
          </section>}

          <section className="db-panel pr-plan pr-premium" aria-labelledby="pr-premium">
            <div className="pr-top">
              <h2 id="pr-premium" className="pr-name"><Icon name="star" size={16} /> Premium</h2>
              {plan.premium && <span className="pr-badge">Active</span>}
            </div>

            {plan.premium ? <TimeLeft plan={plan} /> : (
              <p className="pr-price">{price(plan)} <span>for {plan.days} days</span></p>
            )}

            <p className="pr-plus">Everything in Free, plus</p>
            <ul className="pr-perks">
              {PREMIUM_FEATURES.map((p) => (
                <li key={p.title}>
                  <span className="pr-perk-icon"><Icon name={p.icon} size={17} /></span>
                  <div><strong>{p.title}</strong><p>{p.text}</p></div>
                </li>
              ))}
            </ul>

            <div className="pr-actions">
              {message && (
                <p className={message.isError ? 'db-error-msg' : 'pr-note'} role={message.isError ? 'alert' : 'status'}>{message.text}</p>
              )}
              {plan.premium && (
                <button className="db-btn-light pr-buy" onClick={() => navigate('/analytics')}>
                  Open analytics <Icon name="arrow" size={15} />
                </button>
              )}
              {plan.enabled ? (
                <>
                  <button className={`${plan.premium ? 'db-btn-ghost' : 'db-btn-light'} pr-buy`} onClick={buy} disabled={!!step}>
                    {step === 'confirming' ? 'Confirming payment…'
                      : step === 'paying' ? 'Opening payment…'
                        : plan.premium ? `Add ${plan.days} days for ${price(plan)}` : `Get Premium for ${price(plan)}`}
                  </button>
                  <p className="pr-fine">
                    <Icon name="shield" size={14} />
                    <span>
                      One-time payment through Razorpay, no auto-renewal. <Link to="/refunds">7-day refunds</Link> · <Link to="/terms">Terms</Link>
                    </span>
                  </p>
                  {plan.testMode && <p className="pr-fine">Test mode: no real money is charged.</p>}
                </>
              ) : (
                <p className="pr-note">Payments aren’t available yet, so nothing is locked.</p>
              )}
            </div>
          </section>
        </div>
      )}
    </AppShell>
  );
}

// Days left, and a bar that empties over the last plan's worth of days
function TimeLeft({ plan }) {
  const [now] = useState(() => Date.now());
  const left = Math.max(0, Math.ceil((new Date(plan.premiumUntil) - now) / DAY_MS));
  return (
    <div>
      <p className="pr-price">{left} <span>{left === 1 ? 'day' : 'days'} left, until {longDate(plan.premiumUntil)}</span></p>
      <div className="pr-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, (left / plan.days) * 100)}%` }} /></div>
    </div>
  );
}
