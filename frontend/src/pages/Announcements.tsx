import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { api } from '../api'
import { useBotStatus } from '../components/BotBanner'
import CancelRide from '../components/CancelRide'
import DiscordPost from '../components/DiscordPost'
import PocPicker from '../components/PocPicker'
import PreviewThemeToggle from '../components/PreviewTheme'
import TemplateCard from '../components/TemplateCard'
import { fmtDate } from '../format'
import type { EventsData, Post, SectionData, ServiceType, Slot, Week } from '../types'

const SECTIONS = {
  friday: { code: 'F', title: 'Friday PM', rideWeekday: 5 },
  sunday: { code: 'S', title: 'Sunday Service', rideWeekday: 0 },
  events: { code: 'E', title: 'Special Events', rideWeekday: 0 },
} as const
type SectionKey = keyof typeof SECTIONS

const SLOT_LABELS: Record<Slot, string> = { open: 'Signup post', reminder: 'Reminder', recap: 'Recap' }

export function sectionPath(category: string | null): string {
  return category === 'F' ? '/announcements/friday' : category === 'S' ? '/announcements/sunday' : '/announcements/events'
}

export default function Announcements() {
  const section = useLocation().pathname.split('/')[2] as SectionKey
  const key: SectionKey = section in SECTIONS ? section : 'friday'

  return (
    <section>
      <header className="page-title page-title-row">
        <div>
          <h1>Announcements</h1>
          <p>Everything here looks the way it will in Discord. Click any text to edit it.</p>
        </div>
        <PreviewThemeToggle />
      </header>
      <div className="tabs big-tabs">
        {(Object.keys(SECTIONS) as SectionKey[]).map((k) => (
          <NavLink key={k} to={`/announcements/${k}`} className="tab">{SECTIONS[k].title}</NavLink>
        ))}
      </div>
      {key === 'events' ? <EventsSection /> : <ServiceSection key={key} sectionKey={key} />}
    </section>
  )
}

// ─────────────────────────────────────────────────────────────
// Friday PM / Sunday Service
// ─────────────────────────────────────────────────────────────
function ServiceSection({ sectionKey }: { sectionKey: 'friday' | 'sunday' }) {
  const meta = SECTIONS[sectionKey]
  const qc = useQueryClient()
  const [showPast, setShowPast] = useState(false)
  const [showTemplates, setShowTemplates] = useState(false)
  const [adding, setAdding] = useState(false)

  const { data, isPending, error } = useQuery({
    queryKey: ['section', meta.code],
    queryFn: () => api<SectionData>(`/api/services/${meta.code}`),
  })

  const settings = useMutation({
    mutationFn: (body: { enabled?: boolean; default_type?: ServiceType }) =>
      api(`/api/services/${meta.code}/settings`, 'PUT', body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['section', meta.code] }),
  })

  if (isPending) return <p className="muted">Loading…</p>
  if (error) return <p className="error">{error.message}</p>

  const { enabled, default_type } = data.settings
  const defaultLabel = data.types.find((t) => t.type === default_type)?.label
  const upcoming = data.weeks.filter((w) => w.ride_date >= data.today)
  const past = data.weeks.filter((w) => w.ride_date < data.today).reverse()

  return (
    <div>
      <div className="weekly-bar card">
        <div>
          <strong>
            Post every week automatically{' '}
            <span className={`badge ${enabled ? 'state-sent' : 'state-scheduled'}`}>{enabled ? 'On' : 'Off'}</span>
          </strong>
          <p className="muted small">
            {enabled
              ? `Each week's signup post, reminder and recap are created about a week before the signup post goes out, from the ${defaultLabel} template. New weeks start with the on-site POC as TBD.`
              : 'No new weeks are created automatically. Weeks already listed below still post on schedule.'}
          </p>
        </div>
        <div className="actions">
          {data.types.length > 1 && (
            <label className="inline-label">
              Default
              <select
                value={default_type}
                onChange={(e) => settings.mutate({ default_type: e.target.value as ServiceType })}
                disabled={settings.isPending}
              >
                {data.types.map((t) => <option key={t.type} value={t.type}>{t.label}</option>)}
              </select>
            </label>
          )}
          <button
            className={`switch ${enabled ? 'on' : ''}`}
            role="switch"
            aria-checked={enabled}
            aria-label="Weekly posts"
            disabled={settings.isPending}
            onClick={() => settings.mutate({ enabled: !enabled })}
          >
            <span className="knob" />
          </button>
        </div>
        {settings.error && <p className="error small">{settings.error.message}</p>}
      </div>

      <div className="section-head">
        <h2>Upcoming</h2>
        {!adding && <button className="secondary" onClick={() => setAdding(true)}>Add a week</button>}
      </div>
      {adding && <AddWeek data={data} onDone={() => setAdding(false)} />}
      {upcoming.length === 0 && (
        <div className="empty-state">
          <strong>No upcoming weeks</strong>
          <span>{enabled ? 'The next week appears here about a week before its signup post goes out.' : 'Turn on automatic weekly posts above, or add a week by hand.'}</span>
        </div>
      )}
      {upcoming.map((w) => <WeekBlock key={w.id} week={w} data={data} />)}

      {data.others.length > 0 && (
        <>
          <h2>Other {meta.title} announcements</h2>
          <div className="post-grid">
            {data.others.map((p) => <DiscordPost key={p.id} post={p} footer={<PostLinks post={p} />} />)}
          </div>
        </>
      )}

      <div className="collapsibles">
        <button className="link" onClick={() => setShowTemplates(!showTemplates)}>
          {showTemplates ? 'Hide' : 'Show'} templates
        </button>
        {past.length > 0 && (
          <button className="link" onClick={() => setShowPast(!showPast)}>
            {showPast ? 'Hide' : 'Show'} past weeks ({past.length})
          </button>
        )}
      </div>

      {showTemplates &&
        data.types.map((t) => (
          <div key={t.type}>
            <h2>{t.label} template</h2>
            <div className="post-grid">
              {(['open', 'reminder', 'recap'] as Slot[]).map((slot) =>
                data.templates[t.type]?.[slot] ? (
                  <TemplateCard key={slot} template={data.templates[t.type][slot]} rideWeekday={meta.rideWeekday} />
                ) : null,
              )}
            </div>
          </div>
        ))}

      {showPast && (
        <>
          <h2>Past weeks</h2>
          {past.map((w) => <WeekBlock key={w.id} week={w} data={data} past />)}
        </>
      )}
    </div>
  )
}

function WeekBlock({ week, data, past }: { week: Week; data: SectionData; past?: boolean }) {
  const qc = useQueryClient()
  const bot = useBotStatus()
  const botDown = !!bot.data && !(bot.data.online && bot.data.discord_ready)
  const [poc, setPoc] = useState(week.poc ?? '')
  const [notice, setNotice] = useState<string | null>(null)
  const refresh = () => qc.invalidateQueries({ queryKey: ['section', data.section] })

  const edit = useMutation({
    mutationFn: (body: { poc?: string; type?: ServiceType }) =>
      api<{ updated?: number; not_found_in?: number }>(`/api/services/weeks/${week.id}`, 'PATCH', body),
    onSuccess: (r) => {
      setNotice(r.not_found_in ? `${r.not_found_in} post(s) no longer have an "Onsite POC:" line, so they weren't changed.` : null)
      refresh()
    },
  })
  const restore = useMutation({
    mutationFn: () => api(`/api/services/weeks/${week.id}/restore`, 'POST'),
    onSuccess: () => {
      setNotice(null)
      refresh()
    },
  })
  const [cancelling, setCancelling] = useState(false)

  const anyPosted = week.posts.some((p) => p.state !== 'scheduled')
  const open = week.posts.find((p) => p.series_slot === 'open')
  const cancelled = week.posts.some((p) => p.cancelled_at)
  const live = week.status === 'active' && !cancelled
  const error = edit.error || restore.error
  const pocMissing = !week.poc && live && !past

  return (
    <div className={`week card ${week.status === 'skipped' ? 'skipped' : ''}`}>
      <div className="week-head">
        <div>
          <h3>{fmtDate(week.ride_date)}</h3>
          <div className="meta">
            {data.types.length > 1 && !past && week.status === 'active' ? (
              <select
                value={week.type}
                disabled={anyPosted || edit.isPending || botDown}
                title={anyPosted ? 'Already posting, so the type is locked' : 'Rebuilds this week from the other template'}
                onChange={(e) => {
                  if (window.confirm('Switch templates? This week\'s posts are rebuilt from the other template, so any edits to them are lost.'))
                    edit.mutate({ type: e.target.value as ServiceType })
                }}
              >
                {data.types.map((t) => <option key={t.type} value={t.type}>{t.label}</option>)}
              </select>
            ) : (
              <span>{week.label}</span>
            )}
            {cancelled ? (
              <span className="badge state-cancelled">Ride cancelled</span>
            ) : week.status === 'skipped' && <span className="badge warn-badge">{anyPosted ? 'Skipped' : 'Cancelled before posting'}</span>}
            <span className="muted small">{week.created_by === 'auto' ? 'Created automatically' : `Created by ${week.created_by}`}</span>
          </div>
        </div>
        <div className="actions">
          {open && <Link className="button secondary" to={`/announcements/${open.id}`}>Roster ({open.drivers} drivers · {open.riders} riders)</Link>}
          {open && <Link className="button secondary" to={`/announcements/${open.id}/pairings`}>Pairings</Link>}
          {!past && live && (
            <button className="danger" onClick={() => setCancelling(true)} disabled={botDown}>Cancel ride</button>
          )}
          {!past && week.status === 'skipped' && !cancelled && (
            <button className="secondary" onClick={() => restore.mutate()} disabled={restore.isPending || botDown}>Restore week</button>
          )}
        </div>
      </div>
      {cancelling && (
        <CancelRide
          what={`${fmtDate(week.ride_date)} ${week.label}`}
          path={`/api/services/weeks/${week.id}/cancel`}
          posted={anyPosted}
          signups={open ? open.drivers + open.riders : 0}
          onClose={() => setCancelling(false)}
          onDone={(m) => {
            setCancelling(false)
            setNotice(m)
          }}
        />
      )}

      {live && !past && (
        <form
          className={`poc-row ${pocMissing ? 'missing' : ''}`}
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            edit.mutate({ poc })
          }}
        >
          <PocPicker value={poc} onChange={setPoc} />
          <button type="submit" disabled={edit.isPending || botDown || poc === (week.poc ?? '')}>Save POC</button>
          {pocMissing && <span className="warn small">Not set yet: the posts say "Onsite POC: TBD".</span>}
        </form>
      )}
      {notice && <p className="notice" onClick={() => setNotice(null)}>{notice}</p>}
      {error && <p className="error">{error.message}</p>}

      {week.posts.length === 0 ? (
        <p className="empty">No posts{week.status === 'skipped' ? ' (cancelled before posting)' : ''}.</p>
      ) : (
        <div className="post-grid">
          {week.posts.map((p) => (
            <DiscordPost key={p.id} post={p} label={SLOT_LABELS[p.series_slot ?? 'open']} allowTemplate />
          ))}
        </div>
      )}
    </div>
  )
}

function AddWeek({ data, onDone }: { data: SectionData; onDone: () => void }) {
  const qc = useQueryClient()
  const [type, setType] = useState<ServiceType>(data.settings.default_type)
  const [rideDate, setRideDate] = useState('')
  const [poc, setPoc] = useState('')
  const weekday = data.section === 'F' ? 5 : 0

  const create = useMutation({
    mutationFn: () => api('/api/services/weeks', 'POST', { type, ride_date: rideDate, poc }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['section', data.section] })
      qc.invalidateQueries({ queryKey: ['shortfall'] })
      onDone()
    },
  })

  let problem: string | null = null
  if (rideDate) {
    const [y, m, d] = rideDate.split('-').map(Number)
    if (new Date(Date.UTC(y, m - 1, d)).getUTCDay() !== weekday) problem = `Pick a ${weekday === 5 ? 'Friday' : 'Sunday'}.`
  }

  return (
    <form
      className="card add-week"
      onSubmit={(e) => {
        e.preventDefault()
        if (!problem) create.mutate()
      }}
    >
      <div className="row">
        <label>
          Ride date
          <input type="date" value={rideDate} onChange={(e) => setRideDate(e.target.value)} required />
        </label>
        {data.types.length > 1 && (
          <label>
            Service
            <select value={type} onChange={(e) => setType(e.target.value as ServiceType)}>
              {data.types.map((t) => <option key={t.type} value={t.type}>{t.label}</option>)}
            </select>
          </label>
        )}
        <PocPicker value={poc} onChange={setPoc} label="Onsite POC (optional)" />
      </div>
      {problem && <p className="error small">{problem}</p>}
      {create.error && <p className="error small">{create.error.message}</p>}
      <div className="actions">
        <button type="submit" disabled={create.isPending}>Create week</button>
        <button type="button" className="link" onClick={onDone}>Cancel</button>
      </div>
    </form>
  )
}

// ─────────────────────────────────────────────────────────────
// Special events (and plain announcements)
// ─────────────────────────────────────────────────────────────
function EventsSection() {
  const { data, isPending, error } = useQuery({
    queryKey: ['section', 'E'],
    queryFn: () => api<EventsData>('/api/services/E'),
  })

  return (
    <div>
      <div className="section-head">
        <p className="muted">Special events and other one-off announcements. Edit any post right on its preview.</p>
        <Link className="button" to="/announcements/new?category=E">New announcement</Link>
      </div>
      {isPending && <p className="muted">Loading…</p>}
      {error && <p className="error">{error.message}</p>}
      {data && data.posts.length === 0 && <p className="empty">No special events or other announcements.</p>}
      {data && (
        <div className="post-grid">
          {data.posts.map((p) => <DiscordPost key={p.id} post={p} label={p.content_category === 'E' ? 'Special event' : 'Announcement'} footer={<PostLinks post={p} />} />)}
        </div>
      )}
    </div>
  )
}

function PostLinks({ post }: { post: Post }) {
  const bot = useBotStatus()
  const botDown = !!bot.data && !(bot.data.online && bot.data.discord_ready)
  const [cancelling, setCancelling] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  return (
    <>
      <div className="actions">
        {post.ride_date && <span className="muted small">Ride {fmtDate(post.ride_date)}</span>}
        <Link to={`/announcements/${post.id}`} className="small">
          {post.reactable ? `Roster (${post.drivers} drivers · ${post.riders} riders)` : 'Details'}
        </Link>
        {post.reactable && <Link to={`/announcements/${post.id}/pairings`} className="small">Pairings</Link>}
        {post.reactable && !post.cancelled_at && (
          <button className="link danger-link small" disabled={botDown} onClick={() => setCancelling(true)}>Cancel ride</button>
        )}
      </div>
      {notice && <p className="notice small" onClick={() => setNotice(null)}>{notice}</p>}
      {cancelling && (
        <CancelRide
          what={`"${post.title}"`}
          path={`/api/announcements/${post.id}/cancel`}
          posted={post.state !== 'scheduled'}
          signups={post.drivers + post.riders}
          onClose={() => setCancelling(false)}
          onDone={(m) => {
            setCancelling(false)
            setNotice(m)
          }}
        />
      )}
    </>
  )
}
