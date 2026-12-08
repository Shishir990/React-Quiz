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
  { icon: 'check', title: 'Every quiz and topic' },
  { icon: 'check', title: 'Review of every answer' },
  { icon: 'check', title: 'Leaderboard and streaks' },
  { icon: 'check', title: '10-player live games' },
];

const PREMIUM_FEATURES = [
  { icon: 'check', title: 'Everything in Free' },
  { icon: 'users', title: '50-player live games' },
  { icon: 'results', title: 'Score trends' },
  { icon: 'target', title: 'Strengths and weak spots' },
  { icon: 'download', title: 'CSV export' },
];

const PRO_FEATURES = [
  { icon: 'check', title: 'Everything in Premium' },
  { icon: 'search', title: 'Search for players' },
  { icon: 'userPlus', title: 'Add friends' },
  { icon: 'mail', title: 'Invite friends to games' },
];

const DAY_MS = 24 * 60 * 60 * 1000;
const shortDay = (d) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

const CONFIRM_TRIES = 10;
const CONFIRM_GAP_MS = 2000;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// "₹99" from 9900 paise
const price = (amount, currency) => (amount / 100).toLocaleString('en-IN', {
  style: 'currency', currency, maximumFractionDigits: amount % 100 ? 2 : 0,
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
  const [buying, setBuying] = useState(null); // { id, step: 'paying' | 'confirming' }
  const [message, setMessage] = useState(null); // { text, isError }

  const buy = async (id, name) => {
    setBuying({ id, step: 'paying' });
    setMessage(null);
    try {
      const order = await createOrderApi(id);
      const success = await openCheckout({ ...order, planName: name }, user);
      setBuying({ id, step: 'confirming' });
      // Closed without success: one check, in case they paid in a UPI app and came back
      const paid = await waitUntilPaid(order.orderId, success ? CONFIRM_TRIES : 1);
      await queryClient.invalidateQueries({ queryKey: queryKeys.plan });
      if (paid) setMessage({ text: `Payment received. ${name} is active!` });
      else if (success) setMessage({ text: `Your payment is still being confirmed. ${name} will start by itself; check back in a few minutes and please don’t pay again.` });
    } catch (err) {
      setMessage({ text: err.message, isError: true });
    } finally {
      setBuying(null);
    }
  };

  // The button that buys (or extends) a plan
  const buyButton = (id, name, owned) => {
    const cost = price(plan.plans[id].amount, plan.currency);
    const step = buying?.id === id ? buying.step : '';
    return (
      <button className={`${owned ? 'db-btn-ghost' : 'db-btn-light'} pr-buy`} onClick={() => buy(id, name)} disabled={!!buying}>
        {step === 'confirming' ? 'Confirming payment…'
          : step === 'paying' ? 'Opening payment…'
            : owned ? `Add ${plan.days} days for ${cost}` : `Get ${name} for ${cost}`}
      </button>
    );
  };

  return (
    <AppShell title="Premium">
      <div className="pg-head">
        <div>
          <h1 className="pg-title">Plans</h1>
          <p className="db-section-sub">Every quiz stays free. Upgrade when you want more.</p>
        </div>
      </div>

      {isError && <div className="db-error-msg">{error.message}</div>}
      {message && (
        <p className={`pr-message ${message.isError ? 'db-error-msg' : 'pr-note'}`} role={message.isError ? 'alert' : 'status'}>{message.text}</p>
      )}
      {isPending && <PlansSkeleton />}

      {plan && (
        <>
          <div className="pr-plans">
            <PlanCard id="free" name="Free" features={FREE_FEATURES} cost={price(0, plan.currency)} period="forever">
              <p className="pr-included">
                {plan.pro ? 'Included in Pro' : plan.premium ? 'Included in Premium' : 'Your current plan'}
              </p>
            </PlanCard>

            <PlanCard
              id="premium" name="Premium" features={PREMIUM_FEATURES}
              cost={price(plan.plans.premium.amount, plan.currency)} period={`for ${plan.days} days`}
              until={plan.premium ? plan.premiumUntil : null} days={plan.days}
            >
              {plan.premium && !plan.pro && (
                <button className="db-btn-light pr-buy" onClick={() => navigate('/analytics')}>
                  Open analytics <Icon name="arrow" size={15} />
                </button>
              )}
              {plan.pro ? <p className="pr-included">Included in Pro</p>
                : plan.enabled && buyButton('premium', 'Premium', plan.premium)}
            </PlanCard>

            <PlanCard
              id="pro" name="Pro" features={PRO_FEATURES}
              cost={price(plan.plans.pro.amount, plan.currency)} period={`for ${plan.days} days`}
              until={plan.pro ? plan.proUntil : null} days={plan.days}
            >
              {plan.pro && (
                <button className="db-btn-light pr-buy" onClick={() => navigate('/friends')}>
                  Find friends <Icon name="arrow" size={15} />
                </button>
              )}
              {plan.enabled && buyButton('pro', 'Pro', plan.pro)}
            </PlanCard>
          </div>

          {plan.enabled ? (
            <p className="pr-fine">
              One-time payment through Razorpay, no auto-renewal · <Link to="/refunds">7-day refunds</Link> · <Link to="/terms">Terms</Link>
              {plan.testMode && ' · Test mode: no real money'}
            </p>
          ) : (
            <p className="pr-fine">Payments aren’t available yet, so nothing is locked.</p>
          )}
        </>
      )}
    </AppShell>
  );
}

// One plan. With `until`, it's active and shows the time left instead of the price.
function PlanCard({ id, name, features, cost, period, until, days, children }) {
  return (
    <section className={`db-panel pr-plan is-${id}`} aria-labelledby={`pr-${id}`}>
      <div className="pr-top">
        <h2 id={`pr-${id}`} className="pr-name">{id !== 'free' && <Icon name="star" size={14} />} {name}</h2>
        {until && <span className="pr-badge">Active</span>}
      </div>
      {until ? <TimeLeft until={until} days={days} /> : <p className="pr-price">{cost} <span>{period}</span></p>}
      <ul className="pr-list">
        {features.map((f) => <li key={f.title}><Icon name={f.icon} size={14} /> {f.title}</li>)}
      </ul>
      <div className="pr-actions">{children}</div>
    </section>
  );
}

// The cards in outline while the plan loads
function PlansSkeleton() {
  return (
    <div className="pr-plans" role="status" aria-label="Loading plans">
      {['free', 'premium', 'pro'].map((card) => (
        <div key={card} className="db-panel pr-plan" aria-hidden="true">
          <span className="pr-skel" style={{ width: '40%' }} />
          <span className="pr-skel is-price" />
          {[80, 65, 72, 58].map((w) => <span key={w} className="pr-skel" style={{ width: `${w}%` }} />)}
          <span className="pr-skel is-button" />
        </div>
      ))}
    </div>
  );
}

// Days left, and a bar that empties over the last plan's worth of days
function TimeLeft({ until, days }) {
  const [now] = useState(() => Date.now());
  const left = Math.max(0, Math.ceil((new Date(until) - now) / DAY_MS));
  return (
    <div>
      <p className="pr-price">{left} <span>{left === 1 ? 'day' : 'days'} left, to {shortDay(until)}</span></p>
      <div className="pr-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, (left / days) * 100)}%` }} /></div>
    </div>
  );
}
