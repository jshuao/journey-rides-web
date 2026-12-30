import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'

// ─────────────────────────────────────────────────────────────
// Types (backend/routers/availability.py)
// ─────────────────────────────────────────────────────────────
type PollState = 'open' | 'assigned' | 'closed'
type PollRow = {
  id: string
  month: string
  state: PollState
  rides: number
  drivers: number
  assignments: number
}
type RideSchool = {
  school: School
  post_state: 'sent' | 'closed' | 'cancelled' | null
  riders: number
  seats: number
  available: string[]
  assigned: { user_id: string; assigned_by: string }[]
}
type Ride = { key: string; ride_date: string; ride_type: 'F' | 'S'; schools: RideSchool[] }
type Driver = {
  user_id: string
  display_name: string
  in_server: boolean
  school: School | null
  saved_seats: number | null
  recurring: ('F' | 'S')[]
  available: string[]
  assigned: string[]
}
type PollDetail = { poll: { id: string; month: string; state: PollState }; rides: Ride[]; drivers: Driver[] }
type Member = { user_id: string; display_name: string; username: string; school: string | null }

const SCHOOLS = ['GT', 'Emory'] as const
type School = (typeof SCHOOLS)[number]
const RIDE_TYPE: Record<'F' | 'S', string> = { F: 'Friday PM', S: 'Sunday Service' }
const STATE: Record<PollState, { label: string; cls: string; hint: string }> = {
  open: { label: 'Collecting', cls: 'state-sent', hint: 'Drivers can fill in the form in Discord.' },
  assigned: { label: 'Collecting', cls: 'state-sent', hint: 'Drivers can fill in the form in Discord.' },
  closed: { label: 'Closed', cls: 'state-closed', hint: 'The form is locked. Drivers already available can still be added as riders sign up.' },
}
const HOSTS = [
  { code: 'J', label: 'Joint (GT + Emory drivers)' },
  { code: 'E', label: 'Emory service (GT drivers)' },
  { code: 'G', label: 'GT service (Emory drivers)' },
]

/** '2027-02-05' -> 'Fri, Feb 5' */
function fmtRide(iso: string) {
  return new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}
function fmtMonth(m: string) {
  const [y, mo] = m.split('-').map(Number)
  return new Date(y, mo - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
}
function nextMonth() {
  const d = new Date()
  d.setMonth(d.getMonth() + 1, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
/** Every Friday and Sunday in 'YYYY-MM'. */
function monthRides(month: string): { date: string; type: 'F' | 'S' }[] {
  const [y, m] = month.split('-').map(Number)
  if (!y || !m) return []
  const out: { date: string; type: 'F' | 'S' }[] = []
  for (let day = 1; day <= 31; day++) {
    const d = new Date(y, m - 1, day)
    if (d.getMonth() !== m - 1) break
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    if (d.getDay() === 5) out.push({ date: iso, type: 'F' })
    if (d.getDay() === 0) out.push({ date: iso, type: 'S' })
  }
  return out
}

// ─────────────────────────────────────────────────────────────
// Page
// ─────────────────────────────────────────────────────────────
export default function Availability() {
  const { pollId } = useParams()
  const navigate = useNavigate()
  const [opening, setOpening] = useState(false)

  const polls = useQuery({ queryKey: ['availability'], queryFn: () => api<PollRow[]>('/api/availability') })
  const current = pollId ?? polls.data?.[0]?.id

  return (
    <section>
      <header className="page-title page-title-row">
        <div>
          <h1>Driver availability</h1>
          <p>
            Drivers tick the rides they can make in a form in Discord. Once a ride's signups open, the bot adds
            drivers from that list whenever riders outnumber seats, spreading rides out evenly.
          </p>
        </div>
        {!opening && <button onClick={() => setOpening(true)}>Open a month</button>}
      </header>

      {opening && (
        <OpenMonth
          taken={new Set(polls.data?.map((p) => p.month))}
          onCancel={() => setOpening(false)}
          onOpened={(id) => {
            setOpening(false)
            navigate(`/availability/${id}`)
          }}
        />
      )}

      {polls.isPending && <p className="muted">Loading…</p>}
      {polls.error && <p className="error">{polls.error.message}</p>}
      {polls.data && polls.data.length === 0 && !opening && (
        <div className="card empty-state">
          <strong>No months yet.</strong>
          <p>Open a month to post the availability form in each school's channel.</p>
        </div>
      )}

      {polls.data && polls.data.length > 0 && (
        <div className="tabs month-tabs" role="tablist">
          {polls.data.map((p) => (
            <button
              key={p.id}
              role="tab"
              className={`tab${p.id === current ? ' active' : ''}`}
              onClick={() => navigate(`/availability/${p.id}`)}
            >
              {fmtMonth(p.month)}
              {p.state === 'closed' && <span className="tab-note">closed</span>}
            </button>
          ))}
        </div>
      )}

      {current && <PollView key={current} pollId={current} />}
    </section>
  )
}

// ─────────────────────────────────────────────────────────────
// Open a month
// ─────────────────────────────────────────────────────────────
function OpenMonth({ taken, onCancel, onOpened }: { taken: Set<string>; onCancel: () => void; onOpened: (id: string) => void }) {
  const qc = useQueryClient()
  const [month, setMonth] = useState(nextMonth())
  const [skip, setSkip] = useState<Set<string>>(new Set())
  const [hosts, setHosts] = useState<Record<string, string>>({})
  const rides = useMemo(() => monthRides(month), [month])
  const sundays = rides.filter((r) => r.type === 'S' && !skip.has(r.date))
  useEffect(() => {
    setSkip(new Set())
    setHosts({})
  }, [month])

  const open = useMutation({
    mutationFn: () =>
      api<{ poll_id: string; missing_channels: string[] }>('/api/availability', 'POST', {
        month,
        exclude: [...skip].join(','),
        sunday_host: sundays.map((s) => `${s.date}${hosts[s.date] ?? 'J'}`).join(','),
      }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['availability'] })
      onOpened(r.poll_id)
    },
  })

  const toggleSkip = (d: string) =>
    setSkip((s) => {
      const n = new Set(s)
      if (n.has(d)) n.delete(d)
      else n.add(d)
      return n
    })

  function submit(e: FormEvent) {
    e.preventDefault()
    open.mutate()
  }

  return (
    <form className="card form-card add-form" onSubmit={submit}>
      <h2>Open a month</h2>
      <p className="muted small">
        Posts the availability form in the GT and Emory channels. Drivers who chose "every Friday" or
        "every Sunday" last time will find those already ticked.
      </p>
      <label className="inline-label">
        Month
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} required />
      </label>
      {taken.has(month) && <p className="error small">{fmtMonth(month)} has already been opened.</p>}

      {rides.length > 0 && (
        <>
          <div>
            <h3 className="mini-head">Rides · click to skip a date (e.g. holidays)</h3>
            <div className="chip-row">
              {rides.map((r) => (
                <button
                  type="button"
                  key={r.date}
                  className={`chip${skip.has(r.date) ? ' off' : ' on'}`}
                  onClick={() => toggleSkip(r.date)}
                  title={skip.has(r.date) ? 'Skipped: click to include' : 'Included: click to skip'}
                >
                  {fmtRide(r.date)}
                </button>
              ))}
            </div>
          </div>
          {sundays.length > 0 && (
            <div>
              <h3 className="mini-head">Sunday services · which drivers are needed</h3>
              <div className="host-grid">
                {sundays.map((s) => (
                  <label key={s.date} className="host-row">
                    <span>{fmtRide(s.date)}</span>
                    <select value={hosts[s.date] ?? 'J'} onChange={(e) => setHosts({ ...hosts, [s.date]: e.target.value })}>
                      {HOSTS.map((h) => (
                        <option key={h.code} value={h.code}>{h.label}</option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {open.error && <p className="error">{open.error.message}</p>}
      <div className="row tight modal-foot">
        <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
        <button disabled={open.isPending || taken.has(month) || rides.length === skip.size}>
          {open.isPending ? 'Posting…' : `Open ${fmtMonth(month)}`}
        </button>
      </div>
    </form>
  )
}

// ─────────────────────────────────────────────────────────────
// One month
// ─────────────────────────────────────────────────────────────
function PollView({ pollId }: { pollId: string }) {
  const qc = useQueryClient()
  const [school, setSchool] = useState<School>('GT')
  const [confirm, setConfirm] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [editing, setEditing] = useState<Driver | 'new' | null>(null)
  const [adding, setAdding] = useState<{ ride: Ride; school: School } | null>(null)

  const { data, isPending, error } = useQuery({
    queryKey: ['availability', pollId],
    queryFn: () => api<PollDetail>(`/api/availability/${pollId}`),
  })
  const refresh = () => qc.invalidateQueries({ queryKey: ['availability'] })

  const close = useMutation({
    mutationFn: () => api<{ message: string }>(`/api/availability/${pollId}/close`, 'POST'),
    onSuccess: () => {
      setConfirm(false)
      setMessage('Month closed. The Discord form is locked.')
      refresh()
    },
  })
  const unassign = useMutation({
    mutationFn: (v: { user_id: string; ride: Ride }) =>
      api(`/api/availability/${pollId}/assignments/${v.user_id}?ride_date=${v.ride.ride_date}&ride_type=${v.ride.ride_type}`, 'DELETE'),
    onSuccess: refresh,
  })
  const assign = useMutation({
    mutationFn: (v: { user_id: string; ride: Ride; school: School }) =>
      api(`/api/availability/${pollId}/assignments`, 'POST', {
        user_id: v.user_id,
        ride_date: v.ride.ride_date,
        ride_type: v.ride.ride_type,
        school: v.school,
      }),
    onSuccess: () => {
      setAdding(null)
      refresh()
    },
  })
  if (isPending) return <p className="muted">Loading…</p>
  if (error) return <p className="error">{error.message}</p>
  if (!data) return null

  const { poll, rides, drivers } = data
  const names = new Map(drivers.map((d) => [d.user_id, d]))
  const closed = poll.state === 'closed'
  const schoolRides = rides
    .map((r) => ({ ride: r, s: r.schools.find((s) => s.school === school) }))
    .filter((x): x is { ride: Ride; s: RideSchool } => !!x.s)
  const schoolDrivers = drivers.filter((d) => d.school === school)
  const short = schoolRides.filter(({ s }) => s.post_state === 'sent' && s.riders > s.seats).length
  const actionError = close.error || unassign.error || assign.error

  return (
    <>
      <div className="card poll-bar">
        <div className="poll-status">
          <span className={`badge ${STATE[poll.state].cls}`}>{STATE[poll.state].label}</span>
          <span className="muted small">{STATE[poll.state].hint}</span>
        </div>
        <div className="row tight">
          {confirm ? (
            <span className="confirm-inline">
              Close the month? Drivers can no longer change availability.
              <button className="danger small-button" disabled={close.isPending} onClick={() => close.mutate()}>
                {close.isPending ? 'Closing…' : 'Close month'}
              </button>
              <button className="secondary small-button" onClick={() => setConfirm(false)}>Cancel</button>
            </span>
          ) : (
            !closed && <button className="secondary small-button" onClick={() => setConfirm(true)}>Close month</button>
          )}
        </div>
      </div>

      {message && (
        <div className="notice pre-line" onClick={() => setMessage(null)} title="Click to dismiss">{message}</div>
      )}
      {actionError && <p className="error">{actionError.message}</p>}

      <div className="section-head">
        <div className="tabs" role="tablist">
          {SCHOOLS.map((s) => (
            <button key={s} role="tab" className={`tab${s === school ? ' active' : ''}`} onClick={() => setSchool(s)}>
              {s}
            </button>
          ))}
        </div>
        <span className="muted small">
          {schoolDrivers.length} driver{schoolDrivers.length === 1 ? '' : 's'} responded
          {short > 0 && ` · ${short} open ride${short === 1 ? '' : 's'} short on seats`}
        </span>
      </div>

      <div className="avail-rides">
        {schoolRides.map(({ ride, s }) => {
          const assignedIds = new Set(s.assigned.map((a) => a.user_id))
          const spare = s.available.filter((u) => !assignedIds.has(u))
          const open = s.post_state === 'sent'
          const isShort = open && s.riders > s.seats
          return (
            <div key={ride.key} className={`card ride-avail${isShort ? ' is-short' : ''}`}>
              <div className="ride-avail-head">
                <div>
                  <strong>{fmtRide(ride.ride_date)}</strong>
                  <span className="muted small"> · {RIDE_TYPE[ride.ride_type]}</span>
                </div>
                <span className={`badge ${open ? 'state-sent' : s.post_state === 'cancelled' ? 'state-cancelled' : s.post_state ? 'state-closed' : 'state-scheduled'}`}>
                  {open ? 'Signups open' : s.post_state === 'cancelled' ? 'Ride cancelled' : s.post_state ? 'Signups closed' : 'Not posted yet'}
                </span>
              </div>

              <div className="coverage">
                {s.post_state ? (
                  <>
                    <div className="coverage-bar">
                      <span style={{ width: `${s.riders ? Math.min(100, (s.seats / s.riders) * 100) : 100}%` }} />
                    </div>
                    <span className={`small ${isShort ? 'warn' : 'muted'}`}>
                      {s.seats} seats · {s.riders} rider{s.riders === 1 ? '' : 's'}
                    </span>
                  </>
                ) : (
                  <span className="small muted">
                    {s.available.length} available · drivers are added once signups open
                  </span>
                )}
              </div>

              <div className="chip-row">
                {s.assigned.map((a) => (
                  <span key={a.user_id} className="chip on" title={a.assigned_by.startsWith('web:') ? `Added by ${a.assigned_by.slice(4)}` : 'Added automatically'}>
                    {names.get(a.user_id)?.display_name ?? a.user_id}
                    {!s.available.includes(a.user_id) && <em className="chip-note">not marked available</em>}
                    <button
                      className="chip-x"
                      aria-label="Remove from this ride"
                      title="Remove from this ride"
                      disabled={unassign.isPending}
                      onClick={() => unassign.mutate({ user_id: a.user_id, ride })}
                    >
                      ×
                    </button>
                  </span>
                ))}
                {spare.map((u) => (
                  <button
                    key={u}
                    className="chip spare"
                    title="Available: click to put on this ride now"
                    disabled={assign.isPending}
                    onClick={() => assign.mutate({ user_id: u, ride, school })}
                  >
                    + {names.get(u)?.display_name ?? u}
                  </button>
                ))}
                <button className="chip ghost" onClick={() => setAdding({ ride, school })}>Add someone…</button>
              </div>
            </div>
          )
        })}
        {schoolRides.length === 0 && <p className="muted">No {school} rides this month.</p>}
      </div>

      <div className="section-head">
        <h2>{school} drivers</h2>
        {!closed && (
          <button className="secondary small-button" onClick={() => setEditing('new')}>Fill in for a driver</button>
        )}
      </div>
      {schoolDrivers.length === 0 ? (
        <p className="muted">Nobody from {school} has filled in the form yet.</p>
      ) : (
        <table className="list stack">
          <thead>
            <tr>
              <th>Driver</th>
              <th>Available</th>
              <th className="num">Driving</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {schoolDrivers.map((d) => (
              <tr key={d.user_id}>
                <td className="cell-title">
                  <strong>{d.display_name}</strong>
                  {d.recurring.map((t) => (
                    <span key={t} className="badge subtle" title="Pre-ticked in each new month">
                      every {t === 'F' ? 'Fri' : 'Sun'}
                    </span>
                  ))}
                  {!d.in_server && <span className="badge state-closed">left server</span>}
                </td>
                <td className="small wide" data-label="Available">
                  {d.available.length ? d.available.map((k) => fmtRide(k.split('|')[0])).join(', ') : <span className="muted">none</span>}
                </td>
                <td className="num" data-label="Driving">{d.assigned.length}</td>
                <td className="row-actions">
                  {!closed && <button className="link" onClick={() => setEditing(d)}>Edit</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {editing && (
        <EditDriver
          pollId={pollId}
          school={school}
          rides={schoolRides.map((x) => x.ride)}
          driver={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(msg) => {
            setEditing(null)
            if (msg) setMessage(msg)
            refresh()
          }}
        />
      )}
      {adding && (
        <MemberPicker
          title={`Add a driver · ${fmtRide(adding.ride.ride_date)}`}
          hint={`Puts them on this ${adding.school} ride even if they didn't mark it. They're added to the ride's signup post (now, or when it goes out).`}
          school={adding.school}
          busy={assign.isPending}
          error={assign.error?.message}
          onClose={() => setAdding(null)}
          onPick={(m) => assign.mutate({ user_id: m.user_id, ride: adding.ride, school: adding.school })}
        />
      )}
    </>
  )
}

// ─────────────────────────────────────────────────────────────
// Modals
// ─────────────────────────────────────────────────────────────
function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  )
}

function MemberSearch({ school, onPick }: { school: School; onPick: (m: Member) => void }) {
  const [q, setQ] = useState('')
  const { data, isFetching } = useQuery({
    queryKey: ['members', q],
    queryFn: () => api<Member[]>(`/api/members?q=${encodeURIComponent(q)}`),
    enabled: q.trim().length > 0,
  })
  const list = (data ?? []).slice().sort((a, b) => Number(b.school === school) - Number(a.school === school))
  return (
    <>
      <input autoFocus placeholder="Search by name…" value={q} onChange={(e) => setQ(e.target.value)} />
      {q.trim() && (
        <ul className="pick-list">
          {list.map((m) => (
            <li key={m.user_id}>
              <button type="button" onClick={() => onPick(m)}>
                <span>{m.display_name} <span className="muted small">@{m.username}</span></span>
                <span className={`small ${m.school === school ? 'muted' : 'warn'}`}>{m.school ?? 'no school'}</span>
              </button>
            </li>
          ))}
          {!isFetching && list.length === 0 && <li className="muted small pick-hint">Nobody matches.</li>}
        </ul>
      )}
    </>
  )
}

function MemberPicker(props: { title: string; hint: string; school: School; busy: boolean; error?: string; onClose: () => void; onPick: (m: Member) => void }) {
  return (
    <Modal title={props.title} onClose={props.onClose}>
      <p className="muted small">{props.hint}</p>
      <MemberSearch school={props.school} onPick={(m) => !props.busy && props.onPick(m)} />
      {props.error && <p className="error">{props.error}</p>}
      <div className="row tight modal-foot">
        <button className="secondary" onClick={props.onClose}>Cancel</button>
      </div>
    </Modal>
  )
}

function EditDriver({ pollId, school, rides, driver, onClose, onSaved }: {
  pollId: string
  school: School
  rides: Ride[]
  driver: Driver | null
  onClose: () => void
  onSaved: (message: string | null) => void
}) {
  const [who, setWho] = useState<{ user_id: string; display_name: string } | null>(driver)
  const [picked, setPicked] = useState<Set<string>>(new Set(driver?.available ?? []))
  const save = useMutation({
    mutationFn: () =>
      api<{ auto_assigned: string[] }>(`/api/availability/${pollId}/entries/${who!.user_id}`, 'PUT', {
        school,
        picks: rides.filter((r) => picked.has(r.key)).map((r) => ({ ride_date: r.ride_date, ride_type: r.ride_type })),
      }),
    onSuccess: (r) =>
      onSaved(
        r.auto_assigned.length
          ? `${who!.display_name} was also assigned to ${r.auto_assigned.map((k) => fmtRide(k.split('|')[0])).join(', ')} (those rides were short).`
          : null,
      ),
  })
  const toggle = (k: string) =>
    setPicked((s) => {
      const n = new Set(s)
      if (n.has(k)) n.delete(k)
      else n.add(k)
      return n
    })

  if (!who) {
    return (
      <MemberPicker
        title={`Fill in for a ${school} driver`}
        hint="Pick the driver, then tick the rides they told you they can make."
        school={school}
        busy={false}
        onClose={onClose}
        onPick={(m) => setWho(m)}
      />
    )
  }

  return (
    <Modal title={`${who.display_name}'s availability`} onClose={onClose}>
      <p className="muted small">The same as them filling in the form. Rides they're already driving stay as they are.</p>
      {(['F', 'S'] as const).map((t) => {
        const list = rides.filter((r) => r.ride_type === t)
        if (!list.length) return null
        return (
          <div key={t}>
            <h3>{RIDE_TYPE[t]}</h3>
            <div className="chip-row">
              {list.map((r) => (
                <button type="button" key={r.key} className={`chip ${picked.has(r.key) ? 'on' : 'off'}`} onClick={() => toggle(r.key)} aria-pressed={picked.has(r.key)}>
                  {picked.has(r.key) ? '✓ ' : ''}{fmtRide(r.ride_date)}
                </button>
              ))}
            </div>
          </div>
        )
      })}
      {save.error && <p className="error">{save.error.message}</p>}
      <div className="row tight modal-foot">
        <button className="secondary" onClick={onClose}>Cancel</button>
        <button disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : 'Save'}</button>
      </div>
    </Modal>
  )
}
