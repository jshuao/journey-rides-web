import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, NavLink, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import { useBotStatus } from '../components/BotBanner'
import CancelRide from '../components/CancelRide'
import { deleteMessage } from '../components/DiscordPost'
import Pairings from '../components/Pairings'
import Roster from '../components/Roster'
import { sectionPath } from './Announcements'
import { categoryLabel, fmtDate, fmtDateTime, STATE_LABELS } from '../format'
import type { Announcement, Entry } from '../types'

export default function AnnouncementDetail({ tab }: { tab: 'roster' | 'pairings' }) {
  const { id } = useParams() as { id: string }
  const navigate = useNavigate()
  const qc = useQueryClient()
  const bot = useBotStatus()
  const botDown = !!bot.data && !(bot.data.online && bot.data.discord_ready)
  const [notice, setNotice] = useState<string | null>(null)
  const [showBody, setShowBody] = useState(false)
  const [cancelling, setCancelling] = useState(false)

  const ann = useQuery({
    queryKey: ['announcement', id],
    queryFn: () => api<Announcement>(`/api/announcements/${id}`),
  })
  const entries = useQuery({
    queryKey: ['entries', id],
    queryFn: () => api<Entry[]>(`/api/announcements/${id}/entries`),
    enabled: !!ann.data?.reactable,
  })

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['announcement', id] })
    qc.invalidateQueries({ queryKey: ['announcements'] })
      qc.invalidateQueries({ queryKey: ['section'] })
    qc.invalidateQueries({ queryKey: ['shortfall'] })
  }

  const close = useMutation({
    mutationFn: () => api(`/api/announcements/${id}/close`, 'POST'),
    onSuccess: () => {
      setNotice('Closing signups. The Discord post locks within a few seconds.')
      // The bot's scheduler does the close on its next tick
      setTimeout(refresh, 2500)
    },
  })
  const resync = useMutation({
    mutationFn: () => api(`/api/announcements/${id}/resync-sheet`, 'POST'),
    onSuccess: () => setNotice('Google Sheet rebuilt from the signups.'),
  })
  const remove = useMutation({
    mutationFn: () => api(`/api/announcements/${id}`, 'DELETE'),
    onSuccess: () => {
      refresh()
      navigate(sectionPath(a?.content_category ?? null))
    },
  })

  if (ann.isPending) return <p className="muted">Loading…</p>
  if (ann.error) return <p className="error">{ann.error.message}</p>
  const a = ann.data
  const actionError = close.error || resync.error || remove.error

  const confirmDelete = () => {
    if (window.confirm(deleteMessage(a))) remove.mutate()
  }
  const cancelled = !!a.cancelled_at

  return (
    <section>
      <p className="back-link"><Link to={sectionPath(a.content_category)}>← {a.content_category === 'F' ? 'Friday PM' : a.content_category === 'S' ? 'Sunday Service' : 'Special Events'}</Link></p>
      <div className="page-head">
        <div>
          <h1>{a.title}</h1>
          <div className="meta">
            {cancelled ? (
              <span className="badge state-cancelled">Cancelled</span>
            ) : (
              <span className={`badge state-${a.state}`}>{STATE_LABELS[a.state]}</span>
            )}
            <span>{a.reactable ? categoryLabel(a.content_category) : 'No signups'}</span>
            {a.ride_date && <span>· Ride {fmtDate(a.ride_date)}</span>}
          </div>
          <div className="muted small">
            {a.state === 'scheduled' ? 'Posts' : 'Posted'} {fmtDateTime(a.send_at)}
            {a.reactable && <> · Signups {a.state === 'closed' ? 'closed' : 'close'} {fmtDateTime(a.end_at)}</>}
          </div>
        </div>
        <div className="actions">
          <Link className="button secondary" to={`/announcements/${id}/edit`}>Edit</Link>
          {a.reactable && !cancelled && (
            <button className="secondary" disabled={botDown} onClick={() => setCancelling(true)}>Cancel ride</button>
          )}
          {a.state === 'sent' && a.reactable && !cancelled && (
            <button
              className="secondary"
              disabled={botDown || close.isPending}
              onClick={() => window.confirm('Close signups now?') && close.mutate()}
            >
              Close signups now
            </button>
          )}
          {a.reactable && a.state !== 'scheduled' && (
            <button className="secondary" disabled={botDown || resync.isPending} onClick={() => resync.mutate()}>
              {resync.isPending ? 'Resyncing…' : 'Resync sheet'}
            </button>
          )}
          <button className="danger" disabled={botDown || remove.isPending} onClick={confirmDelete}>
            Delete
          </button>
        </div>
      </div>

      {cancelled && (
        <p className="notice cancelled-notice">
          ❌ This ride was cancelled{a.cancelled_by ? ` by ${a.cancelled_by}` : ''}{a.cancelled_at ? ` on ${fmtDateTime(a.cancelled_at)}` : ''}.
          {a.cancel_reason ? ` Reason: ${a.cancel_reason}` : ''} The roster below is kept for reference.
        </p>
      )}
      {cancelling && (
        <CancelRide
          what={`"${a.title}"`}
          path={a.service_week_id ? `/api/services/weeks/${a.service_week_id}/cancel` : `/api/announcements/${id}/cancel`}
          posted={a.state !== 'scheduled'}
          signups={entries.data?.length ?? 0}
          onClose={() => setCancelling(false)}
          onDone={(m) => {
            setCancelling(false)
            setNotice(m)
            refresh()
            qc.invalidateQueries({ queryKey: ['entries', id] })
            if (a.state === 'scheduled') navigate(sectionPath(a.content_category))
          }}
        />
      )}

      {notice && <p className="notice" onClick={() => setNotice(null)}>{notice}</p>}
      {actionError && <p className="error">{actionError.message}</p>}

      <div className="body-toggle">
        <button className="link small" onClick={() => setShowBody(!showBody)}>{showBody ? 'Hide' : 'Show'} announcement text</button>
        {showBody && <pre className="body-preview">{a.content}</pre>}
      </div>

      {a.reactable ? (
        <>
          <div className="tabs">
            <NavLink end to={`/announcements/${id}`} className="tab">
              Roster{entries.data ? ` (${entries.data.length})` : ''}
            </NavLink>
            <NavLink to={`/announcements/${id}/pairings`} className="tab">Pairings</NavLink>
          </div>
          {entries.error && <p className="error">{entries.error.message}</p>}
          {entries.data &&
            (tab === 'roster' ? (
              <Roster announcement={a} entries={entries.data} botDown={botDown} />
            ) : (
              <Pairings announcement={a} entries={entries.data} />
            ))}
        </>
      ) : (
        <p className="empty">This announcement doesn't take signups.</p>
      )}
    </section>
  )
}
