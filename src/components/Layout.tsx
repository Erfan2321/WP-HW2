import { NavLink, Outlet } from 'react-router-dom';

const NAV_ITEMS = [
  { to: '/', label: 'مجموعه‌ها', end: true },
  { to: '/study', label: 'جلسه مطالعه', end: false },
  { to: '/cards', label: 'همه کارت‌ها', end: false },
  { to: '/settings', label: 'تنظیمات', end: false },
] as const;

export function Layout() {
  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-header-inner">
          <NavLink to="/" className="app-brand">
            جعبه لایتنر
          </NavLink>
          <nav className="app-nav" aria-label="ناوبری اصلی">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  isActive ? 'nav-link active' : 'nav-link'
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className="app-main">
        <Outlet />
      </main>
    </div>
  );
}
