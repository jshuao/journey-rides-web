import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useLogout, useMe } from '../auth'
import BotBanner, { useBotStatus } from './BotBanner'
import { CarIcon, GaugeIcon, LogoutIcon, MegaphoneIcon, UserIcon, UsersIcon, CalendarIcon } from './Icons'

export default function Layout() {
  const me = useMe()
  const logout = useLogout()
  const navigate = useNavigate()
  const bot = useBotStatus().data
  const botOk = !!bot && bot.online && bot.discord_ready
  const botLabel = !bot ? 'Checking bot…' : botOk ? 'Bot online' : !bot.configured ? 'Bot not set up' : 'Bot offline'

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark"><CarIcon size={18} /></span>
          <span>
            Journey Rides
            <small>Admin</small>
          </span>
        </div>

        {!me.data?.must_change_password && (
          <nav className="side-nav">
            {/* On phones this becomes a bottom tab bar with the short labels */}
            <NavLink to="/" end><GaugeIcon /><span className="nav-long">Overview</span><span className="nav-short">Overview</span></NavLink>
            <NavLink to="/announcements"><MegaphoneIcon /><span className="nav-long">Announcements</span><span className="nav-short">Posts</span></NavLink>
            <NavLink to="/availability"><CalendarIcon /><span className="nav-long">Availability</span><span className="nav-short">Drivers</span></NavLink>
            <NavLink to="/admins"><UsersIcon /><span className="nav-long">Admins</span><span className="nav-short">Admins</span></NavLink>
            <NavLink to="/account"><UserIcon /><span className="nav-long">Account</span><span className="nav-short">Account</span></NavLink>
          </nav>
        )}

        <div className="sidebar-foot">
          {!me.data?.must_change_password && (
            <div className={`bot-status ${botOk ? 'on' : bot ? 'off' : ''}`} title={botLabel} aria-label={botLabel}>
              <span className="dot" /> <span className="bot-label">{botLabel}</span>
            </div>
          )}
          <div className="me">
            <span className="avatar">{me.data?.username?.[0]?.toUpperCase()}</span>
            <span className="me-name">{me.data?.username}</span>
            <button
              className="icon-button"
              title="Sign out"
              aria-label="Sign out"
              onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/login') })}
            >
              <LogoutIcon />
            </button>
          </div>
        </div>
      </aside>

      <div className="main">
        <BotBanner />
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
