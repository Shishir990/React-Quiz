import { Link } from 'react-router-dom';

// Footer of the public pages. Razorpay's review looks for the policy links.
export default function SiteFooter() {
  return (
    <footer className="lp-footer">
      <span>© {new Date().getFullYear()} Quizora</span>
      <nav aria-label="Footer">
        <Link to="/topics">Quiz topics</Link>
        <Link to="/terms">Terms</Link>
        <Link to="/privacy">Privacy</Link>
        <Link to="/refunds">Refunds</Link>
        <Link to="/contact">Contact</Link>
        <a href="/api/docs/">API docs</a>
      </nav>
    </footer>
  );
}
