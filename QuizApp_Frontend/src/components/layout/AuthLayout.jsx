import { AuthIcon } from '../auth';
import { useLocation } from 'react-router-dom';
import { Logo } from '../ui';
import { usePageMeta } from '../../utils/seo';
import '../../styles/Auth.css';

const features = [
  'Timed quizzes across every category',
  'Detailed results with answer review',
  'Analytics to track your progress',
  'Compete on the global leaderboard',
];

// Sign in and sign up are worth finding in search; reset and confirm links aren't
const INDEXED = {
  '/login': { title: 'Sign in | Quizora', description: 'Sign in to Quizora to continue your quizzes, streaks and live games.' },
  '/register': { title: 'Create your free account | Quizora', description: 'Join Quizora for free: timed quizzes on many topics, a leaderboard, and live games with friends.' },
};

export default function AuthLayout({ title, subtitle, children }) {
  const { pathname } = useLocation();
  const indexed = INDEXED[pathname];
  usePageMeta(indexed ? { ...indexed, path: pathname } : { title: `${title} | Quizora`, noindex: true });
  return (
    <div className="au-wrapper">
      <aside className="au-panel">
        <div className="au-logo">
          <Logo size={36} />
          <span className="au-logo-name">Quizora</span>
        </div>

        <div className="au-panel-body">
          <h2 className="au-panel-title">Sharpen your knowledge, one quiz at a time.</h2>
          <ul className="au-features">
            {features.map((f) => (
              <li key={f}>
                <span className="au-feature-check"><AuthIcon name="check" size={14} /></span>
                {f}
              </li>
            ))}
          </ul>
        </div>

        <p className="au-panel-foot">© {new Date().getFullYear()} Quizora</p>
      </aside>

      <main className="au-main">
        <div className="au-card">
          <div className="au-logo au-logo-mobile">
            <Logo size={36} />
            <span className="au-logo-name">Quizora</span>
          </div>
          <h1 className="au-title">{title}</h1>
          <p className="au-subtitle">{subtitle}</p>
          {children}
        </div>
      </main>
    </div>
  );
}

