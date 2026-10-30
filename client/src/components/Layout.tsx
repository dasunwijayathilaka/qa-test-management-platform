import { useState, type ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../auth';

const NAV = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/projects', label: 'Projects', end: false },
  { to: '/defects', label: 'Defects', end: false }
];

export default function Layout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);

  return (
    <div className="app-shell">
      <header className="topbar">
        <button
          className="menu-toggle"
          aria-label={open ? 'Close navigation' : 'Open navigation'}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          ☰
        </button>
        <span className="brand">
          <span className="brand-mark">Q</span> QA Test Management
        </span>
        <div className="topbar-user">
          <span className="user-meta">
            {user!.displayName} <span className="role-pill">{user!.role.replace('_', ' ')}</span>
          </span>
          <button className="btn btn-ghost btn-sm" onClick={() => void logout()}>
            Sign out
          </button>
        </div>
      </header>

      <div className="shell-body">
        <nav className={`sidebar ${open ? 'open' : ''}`} aria-label="Primary">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
              onClick={() => setOpen(false)}
            >
              {item.label}
            </NavLink>
          ))}
          {user!.role === 'admin' && (
            <NavLink to="/users" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`} onClick={() => setOpen(false)}>
              Users
            </NavLink>
          )}
          <div className="sidebar-foot">Portfolio project 1</div>
        </nav>
        <main className="content" id="main">
          {children}
        </main>
      </div>
    </div>
  );
}
