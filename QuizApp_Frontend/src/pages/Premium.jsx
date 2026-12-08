import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AppShell from '../components/layout/AppShell';
import { Icon } from '../components/ui';
import { useQuiz } from '../context/QuizContext';
import { usePlan, queryClient, queryKeys } from '../api/queries';
import { createOrderApi, confirmOrderApi } from '../api/payments';
import { openCheckout } from '../utils/razorpay';
import '../styles/Premium.css';

const PERKS = [
  { icon: 'pie', title: 'Full analytics', text: 'Score trends, strengths by category and difficulty, and CSV export.' },
  { icon: 'users', title: 'Bigger live games', text: 'Host up to 50 players in a room instead of 10.' },
];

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
      {isPending && <div className="db-panel pr-card" aria-busy="true">Loading…</div>}

      {plan && (
        <section className="db-panel pr-card">
          {plan.testMode && <p className="pr-note">Test mode: no real money is charged.</p>}

          {plan.premium ? (
            <>
              <p className="pr-status"><Icon name="star" size={18} /> You have Premium</p>
              <p className="db-section-sub">
                Until {new Date(plan.premiumUntil).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}
              </p>
            </>
          ) : (
            <p className="pr-price">{price(plan)} <span>for {plan.days} days</span></p>
          )}

          <ul className="pr-perks">
            {PERKS.map((p) => (
              <li key={p.title}>
                <span className="pr-perk-icon"><Icon name={p.icon} size={18} /></span>
                <div><strong>{p.title}</strong><p>{p.text}</p></div>
              </li>
            ))}
          </ul>

          {message && (
            <p className={message.isError ? 'db-error-msg' : 'pr-note'} role={message.isError ? 'alert' : 'status'}>{message.text}</p>
          )}

          {plan.enabled ? (
            <>
              <button className="db-btn-light pr-buy" onClick={buy} disabled={!!step}>
                {step === 'confirming' ? 'Confirming payment…'
                  : step === 'paying' ? 'Opening payment…'
                    : plan.premium ? `Add ${plan.days} days for ${price(plan)}` : `Get Premium for ${price(plan)}`}
              </button>
              <p className="db-section-sub">One-time payment, no auto-renewal. Paid securely through Razorpay. <Link to="/refunds">7-day refunds</Link> · <Link to="/terms">Terms</Link></p>
            </>
          ) : (
            <p className="pr-note">Payments aren’t available yet, so nothing is locked.</p>
          )}

          {plan.premium && (
            <button className="db-btn-ghost pr-buy" onClick={() => navigate('/analytics')}>Open analytics</button>
          )}
        </section>
      )}
    </AppShell>
  );
}
