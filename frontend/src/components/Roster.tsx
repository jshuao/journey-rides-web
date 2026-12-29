import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useDeferredValue, useState, type FormEvent } from 'react'
import { api } from '../api'
import { AFTER_SERVICE_LABELS, SCHOOLS } from '../format'
import type { AfterService, Announcement, Entry, Member, School } from '../types'

type SheetResult = { sheet_synced?: boolean }
const SHEET_LAG = 'Saved. The Google Sheet is a little behind and will catch up automatically.'

function useRosterRefresh(announcementId: string) {
  const qc = useQueryClient()
  return () => {
    qc.invalidateQueries({ queryKey: ['entries', announcementId] })
    qc.invalidateQueries({ queryKey: ['shortfall'] })
    qc.invalidateQueries({ queryKey: ['announcements'] })
      qc.invalidateQueries({ queryKey: ['section'] })
  }
}

export default function Roster({ announcement, entries, botDown }: { announcement: Announcement; entries: Entry[]; botDown: boolean }) {
  const [adding, setAdding] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const asksFR = announcement.content_category === 'S'
  const drivers = entries.filter((e) => e.role === 'driver')
  const riders = entries.filter((e) => e.role === 'rider')
  const names = Object.fromEntries(entries.map((e) => [e.user_id, e.name]))

  const onResult = (r: SheetResult) => setNotice(r.sheet_synced === false ? SHEET_LAG : null)

  return (
    <div>
      <div className="section-head">
        <p className="muted small">
          Changes here update the Discord dashboard and the Google Sheet. Removing someone is the same as them pressing
          Withdraw.
        </p>
        {!adding && (
          <button onClick={() => setAdding(true)} disabled={botDown}>Add person</button>
        )}
      </div>
      {notice && <p className="notice" onClick={() => setNotice(null)}>{notice}</p>}
      {adding && (
        <AddPerson
          announcement={announcement}
          existing={new Set(entries.map((e) => e.user_id))}
          onDone={(r) => {
            setAdding(false)
            if (r) onResult(r)
          }}
        />
      )}

      <h2>Drivers <span className="muted">({drivers.length} · {drivers.reduce((n, d) => n + (d.seats ?? 0), 0)} seats)</span></h2>
      <EntryTable announcement={announcement} rows={drivers} asksFR={asksFR} names={names} botDown={botDown} onResult={onResult} />

      <h2>Riders <span className="muted">({riders.length})</span></h2>
      <EntryTable announcement={announcement} rows={riders} asksFR={asksFR} names={names} botDown={botDown} onResult={onResult} />
    </div>
  )
}

function EntryTable(props: {
  announcement: Announcement
  rows: Entry[]
  asksFR: boolean
  names: Record<string, string>
  botDown: boolean
  onResult: (r: SheetResult) => void
}) {
  const { rows, asksFR } = props
  if (rows.length === 0) return <p className="empty">Nobody yet.</p>
  const isDriver = rows[0].role === 'driver'
  return (
    <table className="list roster stack">
      <thead>
        <tr>
          <th>Name</th>
          <th>School</th>
          {isDriver && <th className="num">Seats</th>}
          <th>Phone</th>
          <th>Info</th>
          {asksFR && <th>After service</th>}
          {!isDriver && <th>Driver</th>}
          <th />
        </tr>
      </thead>
      <tbody>
        {rows.map((e) => <EntryRow key={e.user_id} entry={e} {...props} />)}
      </tbody>
    </table>
  )
}

function EntryRow({ entry, announcement, asksFR, names, botDown, onResult }: {
  entry: Entry
  announcement: Announcement
  asksFR: boolean
  names: Record<string, string>
  botDown: boolean
  onResult: (r: SheetResult) => void
}) {
  const refresh = useRosterRefresh(announcement.id)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(() => draftFrom(entry))
  const isDriver = entry.role === 'driver'
  const base = `/api/announcements/${announcement.id}/entries/${entry.user_id}`

  const save = useMutation({
    mutationFn: () => {
      const original = draftFrom(entry)
      const changes: Record<string, unknown> = {}
      for (const k of Object.keys(draft) as (keyof typeof draft)[]) {
        if (draft[k] !== original[k]) changes[k] = draft[k]
      }
      if (!isDriver) delete changes.seats
      if (!asksFR) delete changes.after_service
      return Object.keys(changes).length ? api<SheetResult>(base, 'PATCH', changes) : Promise.resolve({})
    },
    onSuccess: (r) => {
      setEditing(false)
      onResult(r)
      refresh()
    },
  })
  const remove = useMutation({
    mutationFn: () => api<SheetResult>(base, 'DELETE'),
    onSuccess: (r) => {
      onResult(r)
      refresh()
    },
  })

  const confirmRemove = () => {
    let msg = `Remove ${entry.name} from this ride? This is the same as them pressing Withdraw: the dashboard, the sheet and the withdraw channel are updated.`
    if (entry.auto_assigned) msg += ' They will also be taken off the availability schedule for this ride, so they are not re-added.'
    if (!isDriver && entry.driver_id) msg += ' Their pairing will be cleared.'
    if (isDriver) msg += ' Any riders paired with them will become unpaired.'
    if (window.confirm(msg)) remove.mutate()
  }

  const error = save.error || remove.error

  if (editing) {
    return (
      <tr className="editing">
        <td className="cell-title">{entry.name}</td>
        <td data-label="School">
          <select value={draft.school} onChange={(e) => setDraft({ ...draft, school: e.target.value as School })}>
            {SCHOOLS.map((s) => <option key={s}>{s}</option>)}
          </select>
        </td>
        {isDriver && (
          <td className="num" data-label="Seats">
            <input className="tiny" type="number" min={1} value={draft.seats} onChange={(e) => setDraft({ ...draft, seats: e.target.value })} />
          </td>
        )}
        <td data-label="Phone"><input className="small-input" type="tel" inputMode="tel" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} placeholder="10 digits" /></td>
        <td data-label="Info"><input value={draft.info} maxLength={130} onChange={(e) => setDraft({ ...draft, info: e.target.value })} /></td>
        {asksFR && (
          <td data-label="After service">
            <AfterServiceSelect value={draft.after_service} onChange={(v) => setDraft({ ...draft, after_service: v })} />
          </td>
        )}
        {!isDriver && <td data-label="Driver">{entry.driver_id ? names[entry.driver_id] : '—'}</td>}
        <td className="row-actions">
          <button onClick={() => save.mutate()} disabled={save.isPending}>Save</button>
          <button className="link" onClick={() => { setEditing(false); setDraft(draftFrom(entry)); save.reset() }}>Cancel</button>
          {error && <div className="error small">{error.message}</div>}
        </td>
      </tr>
    )
  }

  return (
    <tr>
      <td className="cell-title">
        {entry.name}
        {entry.auto_assigned && <span className="badge subtle" title="Added from the availability schedule">scheduled</span>}
        {!entry.in_server && <span className="badge warn-badge">left server</span>}
      </td>
      <td data-label="School">{entry.school}</td>
      {isDriver && <td className="num" data-label="Seats">{entry.seats ? entry.seats : <span className="warn">TBD</span>}</td>}
      <td data-label="Phone">{entry.phone ? <a href={`tel:${entry.phone}`} className="phone-link">{entry.phone}</a> : <span className="muted">—</span>}</td>
      <td className="info-cell" data-label="Info">{entry.info || ''}</td>
      {asksFR && <td data-label="After service">{entry.after_service ? AFTER_SERVICE_LABELS[entry.after_service] : '—'}</td>}
      {!isDriver && <td data-label="Driver">{entry.driver_id ? names[entry.driver_id] ?? '—' : <span className="muted">unpaired</span>}</td>}
      <td className="row-actions">
        <button className="link" onClick={() => setEditing(true)} disabled={botDown}>Edit</button>
        <button className="link danger-link" onClick={confirmRemove} disabled={botDown || remove.isPending}>Remove</button>
        {error && <div className="error small">{error.message}</div>}
      </td>
    </tr>
  )
}

function draftFrom(e: Entry) {
  return {
    school: e.school,
    seats: e.seats ? String(e.seats) : '',
    phone: e.phone ?? '',
    info: e.info ?? '',
    after_service: (e.after_service ?? 'N') as AfterService,
  }
}

function AfterServiceSelect({ value, onChange }: { value: AfterService; onChange: (v: AfterService) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as AfterService)}>
      {(Object.keys(AFTER_SERVICE_LABELS) as AfterService[]).map((k) => (
        <option key={k} value={k}>{AFTER_SERVICE_LABELS[k]}</option>
      ))}
    </select>
  )
}

function AddPerson({ announcement, existing, onDone }: {
  announcement: Announcement
  existing: Set<string>
  onDone: (r: SheetResult | null) => void
}) {
  const refresh = useRosterRefresh(announcement.id)
  const asksFR = announcement.content_category === 'S'
  const [q, setQ] = useState('')
  const query = useDeferredValue(q.trim())
  const [picked, setPicked] = useState<Member | null>(null)
  const [role, setRole] = useState<'driver' | 'rider'>('rider')
  const [school, setSchool] = useState<School>('GT')
  const [seats, setSeats] = useState('')
  const [phone, setPhone] = useState('')
  const [info, setInfo] = useState('')
  const [afterService, setAfterService] = useState<AfterService>('N')

  const results = useQuery({
    queryKey: ['members', query],
    queryFn: () => api<Member[]>(`/api/members?q=${encodeURIComponent(query)}`),
    enabled: query.length >= 2 && !picked,
    refetchInterval: false,
  })

  const pick = (m: Member) => {
    setPicked(m)
    setSchool(m.school ?? 'GT')
    setSeats(m.saved_seats ? String(m.saved_seats) : '')
    setPhone(m.saved_phone ?? '')
  }

  const add = useMutation({
    mutationFn: () =>
      api<SheetResult>(`/api/announcements/${announcement.id}/entries`, 'POST', {
        user_id: picked!.user_id,
        role,
        school,
        seats: role === 'driver' ? seats : undefined,
        phone,
        info,
        after_service: asksFR ? afterService : undefined,
      }),
    onSuccess: (r) => {
      refresh()
      onDone(r)
    },
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    add.mutate()
  }

  return (
    <div className="card add-person">
      <div className="section-head">
        <h2>Add person</h2>
        <button className="link" onClick={() => onDone(null)}>Cancel</button>
      </div>

      {!picked ? (
        <>
          <label>
            Search the Discord server by name
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Start typing a name…" autoFocus />
          </label>
          {results.data && results.data.length === 0 && <p className="muted small">No one matches.</p>}
          {results.data && results.data.length > 0 && (
            <ul className="pick-list">
              {results.data.map((m) => {
                const already = existing.has(m.user_id)
                return (
                  <li key={m.user_id}>
                    <button className="link" disabled={already} onClick={() => pick(m)}>
                      {m.display_name} <span className="muted">@{m.username}</span>
                      {m.school && <span className="badge subtle">{m.school}</span>}
                      {already && <span className="muted small"> already signed up</span>}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      ) : (
        <form onSubmit={submit} className="add-form">
          <p>
            <strong>{picked.display_name}</strong> <span className="muted">@{picked.username}</span>{' '}
            <button type="button" className="link" onClick={() => setPicked(null)}>change</button>
          </p>
          <div className="row">
            <label>
              Role
              <select value={role} onChange={(e) => setRole(e.target.value as 'driver' | 'rider')}>
                <option value="rider">Rider</option>
                <option value="driver">Driver</option>
              </select>
            </label>
            <label>
              School
              <select value={school} onChange={(e) => setSchool(e.target.value as School)}>
                {SCHOOLS.map((s) => <option key={s}>{s}</option>)}
              </select>
            </label>
            {role === 'driver' && (
              <label>
                Seats (optional)
                <input type="number" inputMode="numeric" min={1} value={seats} onChange={(e) => setSeats(e.target.value)} placeholder="Not known yet" />
              </label>
            )}
          </div>
          <div className="row">
            <label>
              Phone (optional)
              <input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10 digits, no dashes" />
            </label>
            <label>
              Info (optional)
              <input value={info} maxLength={130} onChange={(e) => setInfo(e.target.value)} />
            </label>
            {asksFR && (
              <label>
                After service
                <AfterServiceSelect value={afterService} onChange={setAfterService} />
              </label>
            )}
          </div>
          {add.error && <p className="error">{add.error.message}</p>}
          <div className="actions">
            <button type="submit" disabled={add.isPending}>{add.isPending ? 'Adding…' : `Add as ${role}`}</button>
          </div>
        </form>
      )}
    </div>
  )
}
