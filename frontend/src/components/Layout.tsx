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
            <NavLink to="/" end><GaugeIcon /> Overview</NavLink>
            <NavLink to="/announcements"><MegaphoneIcon /> Announcements</NavLink>
            <NavLink to="/availability"><CalendarIcon /> Availability</NavLink>
            <NavLink to="/admins"><UsersIcon /> Admins</NavLink>
            <NavLink to="/account"><UserIcon /> Account</NavLink>
          </nav>
        )}

        <div className="sidebar-foot">
          {!me.data?.must_change_password && (
            <div className={`bot-status ${botOk ? 'on' : bot ? 'off' : ''}`} title={botLabel}>
              <span className="dot" /> {botLabel}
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
