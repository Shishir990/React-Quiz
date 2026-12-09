import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from '../components/ui';
import SiteFooter from '../components/layout/SiteFooter';
import { usePageMeta } from '../utils/seo';
import '../styles/Landing.css';
import '../styles/Policy.css';

const SUPPORT_EMAIL = 'shishirsaklani659@gmail.com';
const LOCATION = 'Noida, Uttar Pradesh, India';
const UPDATED = '8 December 2026'; // change it whenever the text below changes

const Email = () => <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>;

// Terms, privacy, refunds and contact: public pages sharing one layout
function PolicyPage({ title, path, description, dated = true, children }) {
  usePageMeta({ title: `${title} | Quizora`, path, description });
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [title]);

  return (
    <div className="lp">
      <header className="lp-nav">
        <Link to="/" className="lp-brand" aria-label="Quizora home">
          <Logo size={32} />
          <span className="lp-brand-name">Quizora</span>
        </Link>
      </header>
      <main>
        <article className="po">
          <h1>{title}</h1>
          {dated && <p className="po-date">Last updated {UPDATED}</p>}
          {children}
        </article>
      </main>
      <SiteFooter />
    </div>
  );
}

export function Terms() {
  return (
    <PolicyPage title="Terms and conditions" path="/terms" description="The terms for using Quizora and buying its Premium and Pro plans.">
      <p>These terms apply when you use Quizora, a quiz website run by an individual in {LOCATION}. By creating an account or buying a plan, you agree to them.</p>

      <h2>Your account</h2>
      <ul>
        <li>Give a correct email address and keep your password to yourself.</li>
        <li>If you are under 18, use Quizora only with a parent or guardian’s permission, and ask them to make any payment.</li>
        <li>You can ask us to delete your account at any time.</li>
      </ul>

      <h2>Fair use</h2>
      <p>Please don’t:</p>
      <ul>
        <li>cheat, use bots, or try to break or overload the site;</li>
        <li>harass other players;</li>
        <li>publish quizzes that are illegal, hateful, or copied without permission.</li>
      </ul>
      <p>We may remove such content, and may suspend accounts that break these rules.</p>

      <h2>Quizzes you write</h2>
      <p>They stay yours. You allow us to store them and show them to the players in games you host.</p>

      <h2>Premium and Pro</h2>
      <ul>
        <li>Solo quizzes are free. Premium costs ₹99 for 30 days and adds full analytics and live games of up to 50 players.</li>
        <li>Pro costs ₹199 for 30 days. It includes Premium and adds searching for players, sending friend requests and inviting friends to games. Anyone can accept requests and join games.</li>
        <li>If you buy Pro while you have Premium, your remaining Premium days are kept for after Pro ends.</li>
        <li>Each is a one-time payment. Plans don’t renew by themselves, and buying again adds 30 days.</li>
        <li>If the price changes, it won’t affect days you have already bought.</li>
        <li>Payments are handled by Razorpay. Refunds follow our <Link to="/refunds">refund policy</Link>.</li>
      </ul>

      <h2>No guarantees</h2>
      <p>We try to keep Quizora running and its answers correct, but there may be mistakes or downtime. Don’t rely on it for official exams or important decisions. As far as the law allows, our responsibility for any loss is limited to what you paid us in the last 30 days. Nothing here removes rights the law gives you.</p>

      <h2>Changes and law</h2>
      <p>If we change these terms, we’ll update this page and its date. They are governed by the laws of India.</p>

      <h2>Questions</h2>
      <p>Write to <Email />.</p>
    </PolicyPage>
  );
}

export function Privacy() {
  return (
    <PolicyPage title="Privacy policy" path="/privacy" description="What Quizora stores about you and why. No ads, and your data is never sold.">
      <p>This page explains what Quizora stores about you and why. We don’t sell your data or show ads.</p>

      <h2>What we store</h2>
      <ul>
        <li><strong>Account:</strong> your name, email and a scrambled (hashed) password. If you sign in with Google, your Google account ID instead of a password.</li>
        <li><strong>Activity:</strong> your answers, results, unfinished quizzes, quizzes you write, live games, friends and notifications.</li>
        <li><strong>Signed-in devices:</strong> IP address and browser type, so you can see and sign out your devices.</li>
        <li><strong>Payments:</strong> Razorpay’s order and payment numbers, the amount and the date. Your card, UPI and bank details go to Razorpay; we never receive them.</li>
      </ul>

      <h2>Why we use it</h2>
      <p>To sign you in, run quizzes and games, show your progress, provide paid plans, send account emails such as password resets, prevent abuse and fix errors.</p>

      <h2>What other players see</h2>
      <p>Your name and scores on the leaderboard and in live games, and your name in player search. Never your email.</p>

      <h2>Companies that help us</h2>
      <p>They get only what their job needs, and some may process it outside India:</p>
      <ul>
        <li><strong>Vercel</strong> and <strong>Railway</strong> run the website and live games.</li>
        <li><strong>MongoDB Atlas</strong> stores the database.</li>
        <li><strong>Razorpay</strong> takes payments. We pass it your name and email to fill in its form.</li>
        <li><strong>Brevo</strong> sends our emails.</li>
        <li><strong>Google</strong> provides Google sign-in and the site’s fonts.</li>
        <li><strong>Sentry</strong> receives error reports, which may include your account ID.</li>
      </ul>
      <p>We may also share data when the law requires it.</p>

      <h2>Cookies</h2>
      <p>We use cookies only to keep you signed in. Your browser also keeps your light or dark choice, high score and unfinished quizzes. Google and Razorpay may set their own cookies when you use them.</p>

      <h2>How long we keep it</h2>
      <ul>
        <li>Account and activity: until you ask us to delete them.</li>
        <li>Unfinished quizzes: 7 days. Notifications: 30 days.</li>
        <li>Signed-in devices: up to 30 days after you last use them.</li>
        <li>Payment records: as long as tax and accounting law requires, even after your account is deleted.</li>
      </ul>

      <h2>Your choices</h2>
      <p>You can change your name and email in Settings. To get a copy of your data, correct it, delete it or make a complaint, write to <Email /> from your account’s email address.</p>

      <h2>Children</h2>
      <p>If you are under 18, use Quizora only with a parent or guardian’s permission. Parents can ask us to delete a child’s account.</p>
    </PolicyPage>
  );
}

export function Refunds() {
  return (
    <PolicyPage title="Refund and cancellation policy" path="/refunds" description="Quizora's Premium and Pro plans come with a full refund within 7 days of paying, no reason needed.">
      <h2>7-day refunds</h2>
      <p>Not happy with Premium or Pro? Ask within <strong>7 days of paying</strong> for a full refund. You don’t need to give a reason.</p>

      <h2>How to ask</h2>
      <p>Write to <Email /> from your account’s email address, with the payment date and, if you have it, the Razorpay payment ID (it starts with “pay_”).</p>

      <h2>When the money arrives</h2>
      <p>Refunds go back to the way you paid, usually 5 to 7 working days after we approve them. Your bank may take a little longer. The days from that payment end.</p>

      <h2>Payment problems</h2>
      <p>If you were charged twice, or paid but didn’t get your plan, write to us at any time, even after 7 days. We’ll fix it or refund you.</p>

      <h2>Cancelling</h2>
      <p>There is nothing to cancel: Premium and Pro are one-time payments and end by themselves after 30 days.</p>

      <h2>Delivery</h2>
      <p>Premium and Pro are digital, so nothing is shipped. They normally start within a few minutes of paying.</p>
    </PolicyPage>
  );
}

export function Contact() {
  return (
    <PolicyPage title="Contact us" path="/contact" description="How to reach Quizora for help with your account, payments, refunds or privacy." dated={false}>
      <p>For help with your account, payments, refunds or privacy:</p>
      <dl className="po-contact">
        <dt>Email</dt>
        <dd><Email /></dd>
        <dt>Location</dt>
        <dd>{LOCATION}</dd>
      </dl>
      <p>For a payment question, include your account’s email address and the payment date. Never send card numbers, passwords, PINs or OTPs.</p>
    </PolicyPage>
  );
}
