import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { AFTER_SERVICE_LABELS, categoryLabel, fmtDate, fmtDateTime, STATE_LABELS } from '../format'
import type { AfterService, ShortfallItem } from '../types'

export default function Shortfall() {
  const { data, isPending, error } = useQuery({
    queryKey: ['shortfall'],
    queryFn: () => api<ShortfallItem[]>('/api/shortfall'),
  })

  return (
    <section>
      <header className="page-title">
        <h1>Overview</h1>
        <p>Seats against riders for every upcoming ride, by school. Red means a school needs more drivers.</p>
      </header>
      {isPending && <p className="muted">Loading…</p>}
      {error && <p className="error">{error.message}</p>}
      {data && data.length === 0 && <div className="empty-state"><strong>No upcoming rides</strong><span>Rides show up here once a signup announcement is scheduled.</span></div>}
      <div className="card-grid">
        {data?.map((item) => <RideCard key={item.id} item={item} />)}
      </div>
    </section>
  )
}

function RideCard({ item }: { item: ShortfallItem }) {
  const [split, setSplit] = useState(false)
  const anyShort = item.schools.some((s) => s.short > 0)
  const hasSplit = item.content_category === 'S' && item.schools.length > 0

  return (
    <article className={`card ride-card ${anyShort ? 'is-short' : ''}`}>
      <header>
        <Link to={`/announcements/${item.id}`} className="ride-title">{item.title}</Link>
        <div className="meta">
          <span className={`badge state-${item.state}`}>{STATE_LABELS[item.state]}</span>
          <span>{categoryLabel(item.content_category)}</span>
          {item.ride_date && <span>· Ride {fmtDate(item.ride_date)}</span>}
        </div>
        <div className="muted small">
          {item.state === 'scheduled'
            ? `Posts ${fmtDateTime(item.send_at)}`
            : item.state === 'sent'
              ? `Signups close ${fmtDateTime(item.end_at)}`
              : `Signups closed ${fmtDateTime(item.end_at)}`}
        </div>
      </header>

      {item.schools.length === 0 ? (
        <p className="empty">No signups yet.</p>
      ) : (
        <table className="compact">
          <thead>
            <tr>
              <th>School</th>
              <th className="num">Seats</th>
              <th className="num">Riders</th>
              <th className="num">Short</th>
              <th className="num">Unpaired</th>
            </tr>
          </thead>
          <tbody>
            {item.schools.map((s) => (
              <SchoolRows key={s.school} s={s} split={split} />
            ))}
          </tbody>
        </table>
      )}

      <footer>
        {hasSplit && (
          <button className="link" onClick={() => setSplit(!split)}>
            {split ? 'Hide' : 'Show'} food / return split
          </button>
        )}
        {item.schools.length > 0 && (
          <Link to={`/announcements/${item.id}/pairings`} className="button small-button">Pair riders →</Link>
        )}
      </footer>
    </article>
  )
}

function SchoolRows({ s, split }: { s: ShortfallItem['schools'][number]; split: boolean }) {
  return (
    <>
      <tr className={s.short > 0 ? 'row-short' : ''}>
        <td>
          <strong>{s.school}</strong>
          <div className="muted small">
            {s.drivers} driver{s.drivers === 1 ? '' : 's'}
            {s.unknown_seat_drivers > 0 && (
              <span className="warn"> · {s.unknown_seat_drivers} with no seats on file</span>
            )}
          </div>
        </td>
        <td className="num">{s.seats}</td>
        <td className="num">{s.riders}</td>
        <td className="num">{s.short > 0 ? <span className="short">−{s.short}</span> : <span className="ok">✓</span>}</td>
        <td className="num">{s.unpaired || '—'}</td>
      </tr>
      {split &&
        s.by_after_service &&
        (Object.keys(s.by_after_service) as AfterService[]).map((k) => {
          const b = s.by_after_service![k]
          if (!b.drivers && !b.riders) return null
          const short = Math.max(b.riders - b.seats, 0)
          return (
            <tr key={k} className="sub-row">
              <td>↳ {AFTER_SERVICE_LABELS[k]}</td>
              <td className="num">{b.seats}</td>
              <td className="num">{b.riders}</td>
              <td className="num">{short > 0 ? <span className="short">−{short}</span> : '✓'}</td>
              <td className="num">{b.unpaired || '—'}</td>
            </tr>
          )
        })}
    </>
  )
}
