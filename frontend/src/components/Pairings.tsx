import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { api } from '../api'
import { AFTER_SERVICE_LABELS, SCHOOLS } from '../format'
import type { AfterService, Announcement, Entry } from '../types'

type PairResult = { warning: string | null }

/**
 * Whether a rider fits a driver's preferences: same school, and on Sundays a
 * compatible after-service plan. "No preference" (or not asked) fits anything.
 */
function fits(driver: Entry, rider: Entry, asksFR: boolean): boolean {
  if (rider.school !== driver.school) return false
  if (!asksFR) return true
  const d = driver.after_service
  const r = rider.after_service
  return !d || d === 'N' || !r || r === 'N' || d === r
}

/** Exact after-service match ranks above a "no preference" fit */
function rank(driver: Entry, rider: Entry): number {
  return driver.after_service && rider.after_service === driver.after_service ? 0 : 1
}

export default function Pairings({ announcement, entries }: { announcement: Announcement; entries: Entry[] }) {
  const qc = useQueryClient()
  const asksFR = announcement.content_category === 'S'
  const [school, setSchool] = useState<string>('all')
  const [openDriver, setOpenDriver] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const drivers = entries.filter((e) => e.role === 'driver')
  const riders = entries.filter((e) => e.role === 'rider')
  const byId = new Map(entries.map((e) => [e.user_id, e]))
  const ridersOf = (driverId: string) => riders.filter((r) => r.driver_id === driverId)
  const unpaired = riders.filter((r) => !r.driver_id)
  const shownDrivers = drivers
    .filter((d) => school === 'all' || d.school === school)
    .sort((a, b) => a.school.localeCompare(b.school) || a.name.localeCompare(b.name))
  const shownUnpaired = unpaired.filter((r) => school === 'all' || r.school === school)
  const matchingDrivers = (r: Entry) => drivers.filter((d) => fits(d, r, asksFR)).length

  const done = () => {
    qc.invalidateQueries({ queryKey: ['entries', announcement.id] })
    qc.invalidateQueries({ queryKey: ['shortfall'] })
  }
  const pair = useMutation({
    mutationFn: ({ riderId, driverId }: { riderId: string; driverId: string }) =>
      api<PairResult>(`/api/announcements/${announcement.id}/pairings/${riderId}`, 'PUT', { driver_id: driverId }),
    onSuccess: (r) => {
      setNotice(r.warning)
      done()
    },
  })
  const unpair = useMutation({
    mutationFn: (riderId: string) => api(`/api/announcements/${announcement.id}/pairings/${riderId}`, 'DELETE'),
    onSuccess: () => {
      setNotice(null)
      done()
    },
  })
  const busy = pair.isPending || unpair.isPending
  const error = pair.error || unpair.error

  const pairedCount = riders.length - unpaired.length
  const active = openDriver ? byId.get(openDriver) : undefined
  const open = (id: string) => {
    setNotice(null)
    pair.reset()
    unpair.reset()
    setOpenDriver(id)
  }

  return (
    <div>
      <div className="section-head">
        <p className="muted small">
          Click a driver to pick their riders. Pairings are only visible here. They aren't posted to Discord or the
          Google Sheet. {pairedCount} of {riders.length} riders paired.
        </p>
        <div className="filters">
          <select value={school} onChange={(e) => setSchool(e.target.value)} aria-label="School">
            <option value="all">All schools</option>
            {SCHOOLS.map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
      </div>

      {drivers.length === 0 && riders.length === 0 ? (
        <p className="empty">No signups yet.</p>
      ) : (
        <div className="pairing-board">
          <div className="unpaired-col card">
            <h2>Unpaired riders <span className="muted">({shownUnpaired.length})</span></h2>
            {shownUnpaired.length === 0 && <p className="muted small">Everyone shown is paired.</p>}
            <ul className="rider-list">
              {shownUnpaired.map((r) => {
                const n = matchingDrivers(r)
                return (
                  <li key={r.user_id}>
                    <RiderLabel rider={r} asksFR={asksFR} />
                    <span className={`small ${n ? 'muted' : 'warn'}`}>
                      {n || 'No'} matching driver{n === 1 ? '' : 's'}
                    </span>
                  </li>
                )
              })}
            </ul>
          </div>

          <div className="drivers-col">
            {shownDrivers.length === 0 && <p className="empty">No drivers{school !== 'all' && ` at ${school}`}.</p>}
            {shownDrivers.map((d) => {
              const assigned = ridersOf(d.user_id)
              const seats = d.seats ?? 0
              const matching = unpaired.filter((r) => fits(d, r, asksFR)).length
              return (
                <div
                  key={d.user_id}
                  className={`card driver-card clickable ${assigned.length > seats ? 'over' : ''}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => open(d.user_id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      open(d.user_id)
                    }
                  }}
                >
                  <div className="driver-head">
                    <DriverLabel driver={d} asksFR={asksFR} />
                    <Capacity used={assigned.length} seats={seats} />
                  </div>
                  {assigned.length === 0 ? (
                    <p className="muted small">No riders yet.</p>
                  ) : (
                    <ul className="rider-list">
                      {assigned.map((r) => (
                        <li key={r.user_id}>
                          <RiderLabel rider={r} asksFR={asksFR} showSchool={r.school !== d.school} />
                        </li>
                      ))}
                    </ul>
                  )}
                  <span className="pick-hint">+ Add riders{matching ? ` (${matching} matching)` : ''}</span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {active && (
        <RiderPicker
          driver={active}
          riders={riders}
          byId={byId}
          asksFR={asksFR}
          busy={busy}
          notice={notice}
          error={error}
          onAssign={(riderId) => pair.mutate({ riderId, driverId: active.user_id })}
          onUnassign={(riderId) => unpair.mutate(riderId)}
          onClose={() => setOpenDriver(null)}
        />
      )}
    </div>
  )
}

function RiderPicker({ driver, riders, byId, asksFR, busy, notice, error, onAssign, onUnassign, onClose }: {
  driver: Entry
  riders: Entry[]
  byId: Map<string, Entry>
  asksFR: boolean
  busy: boolean
  notice: string | null
  error: Error | null
  onAssign: (riderId: string) => void
  onUnassign: (riderId: string) => void
  onClose: () => void
}) {
  const [showAll, setShowAll] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const assigned = riders.filter((r) => r.driver_id === driver.user_id)
  const seats = driver.seats ?? 0
  const full = seats > 0 && assigned.length >= seats
  const byName = (a: Entry, b: Entry) => a.name.localeCompare(b.name)

  const matches = riders
    .filter((r) => !r.driver_id && fits(driver, r, asksFR))
    .sort((a, b) => rank(driver, a) - rank(driver, b) || byName(a, b))
  // Everyone else: other schools or plans, or riders already with another driver
  const others = riders
    .filter((r) => r.driver_id !== driver.user_id && !matches.includes(r))
    .sort((a, b) => Number(!!a.driver_id) - Number(!!b.driver_id) || byName(a, b))

  const wants = [driver.school, asksFR && driver.after_service ? AFTER_SERVICE_LABELS[driver.after_service] : null]
    .filter(Boolean)
    .join(' · ')

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal card"
        role="dialog"
        aria-modal="true"
        aria-label={`Riders for ${driver.name}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="driver-head">
          <div>
            <h2>{driver.name}</h2>
            <span className="muted small">{wants}</span>
          </div>
          <div className="actions">
            <Capacity used={assigned.length} seats={seats} />
            <button className="link" onClick={onClose} aria-label="Close">✕</button>
          </div>
        </div>
        {driver.info && <p className="muted small">“{driver.info}”</p>}
        {notice && <p className="notice warn-notice">{notice}</p>}
        {error && <p className="error small">{error.message}</p>}

        <h3>In this car</h3>
        {assigned.length === 0 ? (
          <p className="muted small">Nobody yet. Click a rider below to add them.</p>
        ) : (
          <ul className="pick-list">
            {assigned.map((r) => (
              <li key={r.user_id}>
                <button onClick={() => onUnassign(r.user_id)} disabled={busy}>
                  <RiderLabel rider={r} asksFR={asksFR} showSchool={r.school !== driver.school} />
                  <span className="pick-action remove">Remove</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <h3>Matching riders</h3>
        {full && <p className="warn small">This car is full. You can still add riders, but they'll go over the seat count.</p>}
        {matches.length === 0 ? (
          <p className="muted small">No unpaired riders match this driver.</p>
        ) : (
          <ul className="pick-list">
            {matches.map((r) => (
              <li key={r.user_id}>
                <button onClick={() => onAssign(r.user_id)} disabled={busy}>
                  <RiderLabel rider={r} asksFR={asksFR} showSchool={false} />
                  <span className="pick-action">Add</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {others.length > 0 && (
          <>
            <button className="link small align-start" onClick={() => setShowAll(!showAll)}>
              {showAll ? 'Hide' : 'Show'} other riders ({others.length})
            </button>
            {showAll && (
              <ul className="pick-list">
                {others.map((r) => {
                  const current = r.driver_id ? byId.get(r.driver_id) : undefined
                  return (
                    <li key={r.user_id}>
                      <button onClick={() => onAssign(r.user_id)} disabled={busy}>
                        <span>
                          <RiderLabel rider={r} asksFR={asksFR} />
                          {current && <span className="muted small"> · with {current.name}</span>}
                        </span>
                        <span className="pick-action">{current ? 'Move here' : 'Add'}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}
        <div className="actions modal-foot">
          <button onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  )
}

function Capacity({ used, seats }: { used: number; seats: number }) {
  const cls = used > seats ? 'short' : used === seats && seats > 0 ? 'ok' : ''
  return <span className={`capacity ${cls}`}>{used}/{seats || '?'} seats</span>
}

function DriverLabel({ driver, asksFR }: { driver: Entry; asksFR: boolean }) {
  return (
    <div>
      <strong>{driver.name}</strong> <span className="muted small">{driver.school}</span>
      {asksFR && driver.after_service && (
        <span className="badge subtle">{AFTER_SERVICE_LABELS[driver.after_service as AfterService]}</span>
      )}
    </div>
  )
}

function RiderLabel({ rider, asksFR, showSchool = true }: { rider: Entry; asksFR: boolean; showSchool?: boolean }) {
  return (
    <span className="rider-label">
      {rider.name}
      {showSchool && <span className="muted small"> {rider.school}</span>}
      {asksFR && rider.after_service && (
        <span className="badge subtle">{AFTER_SERVICE_LABELS[rider.after_service as AfterService]}</span>
      )}
    </span>
  )
}
