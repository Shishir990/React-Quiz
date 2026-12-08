import { Link } from 'react-router-dom';
import { Icon } from '../ui';

// Shown in place of something only Pro players can do
export default function ProUpsell({ text }) {
  return (
    <div className="nt-invite-empty">
      <p className="db-section-sub">{text}</p>
      <Link className="db-btn-light fr-btn" to="/premium"><Icon name="star" size={14} /> Get Pro</Link>
    </div>
  );
}
