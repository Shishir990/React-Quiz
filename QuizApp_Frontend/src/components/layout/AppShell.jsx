import { useState, useEffect, useRef } from 'react';
import { NavLink, useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { useQuiz } from '../../context/QuizContext';
import { initialsOf } from '../../utils/format';
import { Icon, ThemeToggle, Logo, PlanBadge } from '../ui';
import NotificationBell from '../social/NotificationBell';
import { useFriends, usePlanName, usePremiumLocked, useProLocked } from '../../api/queries';
import '../../styles/Dashboard.css';

// Sidebar groups, each under a small heading
const NAV_GROUPS = [
  {
    label: 'Main menu',
    items: [
      { label: 'Dashboard', icon: 'dashboard', to: '/dashboard' },
      { label: 'My Quizzes', icon: 'quizzes', to: '/quizzes' },
      { label: 'Results', icon: 'results', to: '/results' },
      { label: 'Analytics', icon: 'pie', to: '/analytics', plan: 'Premium' },
      { label: 'Leaderboard', icon: 'trophy', to: '/leaderboard' },
    ],
  },
  {
    label: 'Activity',
    items: [
      { label: 'Live game', icon: 'play', to: '/live' },
      { label: 'Friends', icon: 'users', to: '/friends', badge: 'requests', plan: 'Pro' },
      { label: 'Quiz builder', icon: 'edit', to: '/builder' },
    ],
  },
  {
    label: 'Account',
    items: [
      { label: 'Admin console', icon: 'shield', to: '/admin', adminOnly: true },
      { label: 'Premium', icon: 'star', to: '/premium' },
      { label: 'Settings', icon: 'settings', to: '/settings' },
    ],
  },
];

// Pages the top bar searches in place (they read ?q=), and what it says there
const SEARCH_IN_PLACE = {
  '/quizzes': { placeholder: 'Search quizzes or topics…', label: 'Search quizzes' },
  '/results': { placeholder: 'Search results by quiz, score or date…', label: 'Search your results' },
};

// Top bar search: on My Quizzes and Results it filters the page as you type
// (writes ?q=); on other pages, Enter opens My Quizzes with the search.
// Ctrl K / ⌘K focuses it.
function TopSearch() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [params, setParams] = useSearchParams();
  const here = SEARCH_IN_PLACE[pathname];
  const query = here ? params.get('q') || '' : '';
  // Local text so fast typing never loses letters while the URL catches up
  const [text, setText] = useState(query);
  const inputRef = useRef(null);

  // The page cleared the search itself (e.g. "Clear filters"): empty the box too
  const [lastQuery, setLastQuery] = useState(query);
  if (lastQuery !== query) {
    setLastQuery(query);
    if (!query) setText('');
  }

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const change = (value) => {
    setText(value);
    if (!here) return;
    const next = new URLSearchParams(params);
    if (value.trim()) next.set('q', value); else next.delete('q');
    setParams(next, { replace: true });
  };

  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

  return (
    <form
      className="db-search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (!here && text.trim()) navigate('/quizzes?q=' + encodeURIComponent(text.trim()));
      }}
    >
      <Icon name="search" size={16} />
      <input
        ref={inputRef}
        type="search"
        placeholder={here?.placeholder || 'Search quizzes or topics…'}
        aria-label={here?.label || 'Search quizzes'}
        className="db-search-input"
        value={text}
        onChange={(e) => change(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && (change(''), e.currentTarget.blur())}
      />
      <kbd className="db-search-kbd">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
    </form>
  );
}

// `locked` names the plans this player doesn't have yet, e.g. { Premium: true }.
// A locked item still opens: its page says what the plan adds.
function NavItem({ item, badges, locked }) {
  const count = item.badge ? badges[item.badge] : 0;
  const content = (
    <>
      <Icon name={item.icon} size={17} />{item.label}
      {count > 0 && <span className="db-nav-badge" aria-label={`${count} waiting`}>{count > 9 ? '9+' : count}</span>}
      {count === 0 && locked[item.plan] && (
        <span className="db-nav-plan" title={`Part of ${item.plan}`}>
          <Icon name="star" size={9} />{item.plan}
        </span>
      )}
    </>
  );
  if (!item.to) return <a className="db-nav-item" href="#">{content}</a>;
  return (
    <NavLink to={item.to} className={({ isActive }) => `db-nav-item ${isActive ? 'active' : ''}`}>
      {content}
    </NavLink>
  );
}

function LiveClock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="db-clock">
      <Icon name="clock" size={16} />
      <div>
        <p className="db-clock-time">
          {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
        </p>
        <p className="db-clock-date">
          {now.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
        </p>
      </div>
    </div>
  );
}

function UserMenu({ user, initials, plan, onLogout }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  // Close on outside click or Escape
  useEffect(() => {
    if (!open) return;
    const onClick = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="db-user-menu" ref={ref}>
      <button
        className={`db-navbar-user ${open ? 'is-open' : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <div className="db-avatar db-avatar-brand">
          {initials}
          {/* Small screens hide the name, so the avatar carries the sign */}
          {plan && <span className="db-plan-dot" role="img" aria-label={`${plan} member`}><Icon name="star" size={9} /></span>}
        </div>
        <div className="db-navbar-user-info">
          <p className="db-navbar-name">{user?.name || 'User'}</p>
          <PlanBadge plan={plan} />
          {(!plan || user?.role === 'admin') && <p className="db-navbar-role">{user?.role || 'player'}</p>}
        </div>
        <Icon name="chevron" size={14} />
      </button>

      {open && (
        <div className="db-dropdown" role="menu">
          <div className="db-dropdown-head">
            <p className="db-dropdown-name">{user?.name || 'User'} <PlanBadge plan={plan} /></p>
            {user?.email && <p className="db-dropdown-email">{user.email}</p>}
          </div>
          <button className="db-dropdown-item db-dropdown-danger" role="menuitem" onClick={onLogout}>
            <Icon name="logout" size={16} /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

// Sidebar + top navbar shared by every signed-in page
export default function AppShell({ title, children }) {
  const { user, logout, isAdmin } = useQuiz();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Close the mobile drawer with Escape
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e) => e.key === 'Escape' && setDrawerOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  useEffect(() => {
    document.title = `${title} · Quizora`;
  }, [title]);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const initials = initialsOf(user?.name);
  const plan = usePlanName();

  // Friend requests waiting for an answer, shown on the Friends item
  const { data: friendLists } = useFriends({ enabled: !!user });
  const badges = { requests: friendLists?.incoming?.length || 0 };
  const locked = { Premium: usePremiumLocked(), Pro: useProLocked() };

  return (
    <div className="db-wrapper">

      {/* Backdrop behind the mobile drawer */}
      <div
        className={`db-backdrop ${drawerOpen ? 'is-open' : ''}`}
        onClick={() => setDrawerOpen(false)}
        aria-hidden="true"
      />

      {/* Sidebar */}
      <aside
        id="db-sidebar"
        className={`db-sidebar ${drawerOpen ? 'is-open' : ''}`}
        onClick={(e) => e.target.closest('.db-nav-item') && setDrawerOpen(false)}
      >
        <div className="db-logo">
          <Logo size={34} />
          <span className="db-logo-name">Quizora</span>
          <button
            className="db-drawer-close"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close menu"
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        {NAV_GROUPS.map((group) => (
          <div className="db-nav-group" key={group.label}>
            <p className="db-nav-label" id={`nav-${group.label.replace(/\s+/g, '-').toLowerCase()}`}>{group.label}</p>
            <nav className="db-nav" aria-labelledby={`nav-${group.label.replace(/\s+/g, '-').toLowerCase()}`}>
              {group.items.filter((item) => !item.adminOnly || isAdmin).map((item) => <NavItem key={item.label} item={item} badges={badges} locked={locked} />)}
            </nav>
          </div>
        ))}

        <div className="db-sidebar-user">
          <div className="db-avatar db-avatar-brand">{initials}</div>
          <div className="db-sidebar-user-info">
            <p className="db-sidebar-name">{user?.name || 'User'}</p>
            <p className="db-sidebar-role">{user?.role || 'player'}</p>
          </div>
          <button className="db-logout-btn" onClick={handleLogout} title="Logout" aria-label="Logout">
            <Icon name="logout" size={16} />
          </button>
        </div>
      </aside>

      {/* Main */}
      <main className="db-main">

        {/* Navbar */}
        <header className="db-navbar">
          <button
            className="db-icon-btn db-menu-btn"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open menu"
            aria-controls="db-sidebar"
            aria-expanded={drawerOpen}
          >
            <Icon name="menu" size={18} />
          </button>
          <div className="db-navbar-title">
            <p className="db-crumb">Quizora / <span>{title}</span></p>
            <h2 className="db-navbar-heading">{title}</h2>
          </div>

          <TopSearch />

          <div className="db-navbar-right">
            <LiveClock />
            <ThemeToggle className="db-icon-btn" />
            <NotificationBell />
            <UserMenu user={user} initials={initials} plan={plan} onLogout={handleLogout} />
          </div>
        </header>

        <div className="db-content">{children}</div>
      </main>
    </div>
  );
}
