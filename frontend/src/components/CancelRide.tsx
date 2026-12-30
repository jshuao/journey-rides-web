import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { api } from '../api'

type Result = { unscheduled?: number | boolean; cancelled?: number; notified: number; not_reached: string[] }

/**
 * Cancel a ride at any stage. Posts that haven't gone out are just
 * unscheduled; posted ones are marked cancelled in Discord, lose their
 * buttons, and (optionally) everyone signed up gets a DM.
 */
export default function CancelRide({ what, path, posted, signups, onClose, onDone }: {
  /** e.g. "Fri, Jan 9 Friday PM" */
  what: string
  /** API path to POST to: /api/services/weeks/{id}/cancel or /api/announcements/{id}/cancel */
  path: string
  /** Has the signup post (or anything) gone out yet? */
  posted: boolean
  signups: number
  onClose: () => void
  onDone: (message: string) => void
}) {
  const qc = useQueryClient()
  const [reason, setReason] = useState('')
  const [notify, setNotify] = useState(true)

  const cancel = useMutation({
    mutationFn: () => api<Result>(path, 'POST', { reason: reason.trim() || null, notify: posted && notify }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['section'] })
      qc.invalidateQueries({ queryKey: ['announcement'] })
      qc.invalidateQueries({ queryKey: ['shortfall'] })
      qc.invalidateQueries({ queryKey: ['availability'] })
      let msg = `${what} is cancelled.`
      if (posted && notify) {
        msg += r.notified ? ` Messaged ${r.notified} ${r.notified === 1 ? 'person' : 'people'} who signed up.` : ''
        if (r.not_reached?.length) msg += ` ${r.not_reached.length} couldn't be DM'd (DMs closed); they're listed in the admin channel.`
      }
      onDone(msg)
    },
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    cancel.mutate()
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal card" role="dialog" aria-label="Cancel ride" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2>Cancel {what}?</h2>
        {posted ? (
          <>
            <p className="muted small">
              Posts that haven't gone out are unscheduled. Posts already in Discord stay up but say
              <strong> ❌ This ride has been cancelled</strong>, and their signup buttons are removed. The roster is kept.
            </p>
            <label>
              Reason (optional, shown on the post{notify ? ' and in the message' : ''})
              <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Not enough drivers this week" />
            </label>
            <label className="checkbox">
              <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
              DM everyone who signed up ({signups})
            </label>
          </>
        ) : (
          <p className="muted small">Nothing has posted yet, so its posts are just unscheduled. Nobody is messaged.</p>
        )}
        {cancel.error && <p className="error small">{cancel.error.message}</p>}
        <div className="row tight modal-foot">
          <button type="button" className="secondary" onClick={onClose} disabled={cancel.isPending}>Keep ride</button>
          <button type="submit" className="danger-solid" disabled={cancel.isPending}>
            {cancel.isPending ? 'Cancelling…' : 'Cancel ride'}
          </button>
        </div>
      </form>
    </div>
  )
}
