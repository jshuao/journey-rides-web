import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { api } from '../api'
import { CopyIcon } from '../components/Icons'
import { fmtDateTime } from '../format'

type AdminRow = {
  id: number
  username: string
  display_name: string | null
  phone: string | null
  is_poc: boolean
  is_active: boolean
  must_change_password: boolean
  created_at: string
  created_by: string | null
  last_login_at: string | null
  is_you: boolean
}

type Credentials = { username: string; temporary_password: string; reset?: boolean }

export default function Admins() {
  const qc = useQueryClient()
  const [adding, setAdding] = useState(false)
  const [creds, setCreds] = useState<Credentials | null>(null)
  const [confirming, setConfirming] = useState<{ id: number; action: 'reset' | 'deactivate' } | null>(null)
  const [editing, setEditing] = useState<AdminRow | null>(null)

  const { data, isPending, error } = useQuery({
    queryKey: ['admins'],
    queryFn: () => api<AdminRow[]>('/api/admins'),
  })
  const refresh = () => qc.invalidateQueries({ queryKey: ['admins'] })

  const reset = useMutation({
    mutationFn: (id: number) => api<Credentials>(`/api/admins/${id}/reset-password`, 'POST'),
    onSuccess: (c) => {
      setConfirming(null)
      setCreds({ ...c, reset: true })
      refresh()
    },
  })
  const setActive = useMutation({
    mutationFn: ({ id, active }: { id: number; active: boolean }) => api(`/api/admins/${id}/active`, 'PUT', { active }),
    onSuccess: () => {
      setConfirming(null)
      refresh()
    },
  })
  const actionError = reset.error || setActive.error
  const busy = reset.isPending || setActive.isPending

  return (
    <section>
      <header className="page-title page-title-row">
        <div>
          <h1>Admins</h1>
          <p>
            Everyone who can sign in to this site. Admins with a phone number show up in the on-site POC list on
            Announcements.
          </p>
        </div>
        {!adding && !creds && <button onClick={() => setAdding(true)}>Add admin</button>}
      </header>

      {creds && <CredentialsCard creds={creds} onDone={() => setCreds(null)} />}
      {adding && (
        <AddAdmin
          onCancel={() => setAdding(false)}
          onCreated={(c) => {
            setAdding(false)
            setCreds(c)
            refresh()
          }}
        />
      )}

      {editing && (
        <EditContact
          admin={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            refresh()
            qc.invalidateQueries({ queryKey: ['pocs'] })
            qc.invalidateQueries({ queryKey: ['me'] })
          }}
        />
      )}

      {isPending && <p className="muted">Loading…</p>}
      {error && <p className="error">{error.message}</p>}
      {actionError && <p className="error">{actionError.message}</p>}

      {data && (
        <table className="list admins-table stack">
          <thead>
            <tr>
              <th>Admin</th>
              <th>Phone</th>
              <th>POC list</th>
              <th>Status</th>
              <th>Last sign-in</th>
              <th>Added</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.map((a) => {
              const asking = confirming?.id === a.id ? confirming.action : null
              return (
                <tr key={a.id} className={a.is_active ? '' : 'inactive'}>
                  <td className="cell-title">
                    <div className="admin-name">
                      <span className="avatar small-avatar">{a.username[0].toUpperCase()}</span>
                      <span className="admin-names">
                        <strong>{a.display_name || a.username}</strong>
                        {a.display_name && <span className="muted small">{a.username}</span>}
                      </span>
                      {a.is_you && <span className="badge subtle">You</span>}
                    </div>
                  </td>
                  <td data-label="Phone">
                    {a.phone ? <a className="phone-link" href={`tel:${a.phone}`}>{a.phone}</a> : <span className="muted small">None</span>}
                  </td>
                  <td data-label="POC list" className="small">
                    {!a.is_active ? <span className="muted">No</span>
                      : !a.phone ? <span className="muted">Needs a phone</span>
                      : a.is_poc ? 'Listed' : <span className="muted">Hidden</span>}
                  </td>
                  <td data-label="Status">
                    {!a.is_active ? (
                      <span className="badge state-closed">Deactivated</span>
                    ) : a.must_change_password ? (
                      <span className="badge warn-badge" title="Hasn't set their own password yet">Invite pending</span>
                    ) : (
                      <span className="badge state-sent">Active</span>
                    )}
                  </td>
                  <td className="muted small" data-label="Last sign-in">{a.last_login_at ? fmtDateTime(a.last_login_at) : 'Never'}</td>
                  <td className="muted small" data-label="Added">
                    {fmtDateTime(a.created_at).split(',').slice(0, 2).join(',')}
                    {a.created_by && <> · by {a.created_by}</>}
                  </td>
                  <td className="row-actions">
                    {asking ? (
                      <span className="confirm-inline">
                        {asking === 'reset'
                          ? `Give ${a.username} a new temporary password?`
                          : `Turn off ${a.username}'s access?`}
                        <button
                          className={`small-button ${asking === 'deactivate' ? 'danger' : ''}`}
                          disabled={busy}
                          onClick={() => (asking === 'reset' ? reset.mutate(a.id) : setActive.mutate({ id: a.id, active: false }))}
                        >
                          {asking === 'reset' ? 'Reset' : 'Deactivate'}
                        </button>
                        <button className="link" onClick={() => setConfirming(null)}>Cancel</button>
                      </span>
                    ) : a.is_you ? (
                      <button className="link" onClick={() => setEditing(a)}>Edit contact</button>
                    ) : a.is_active ? (
                      <>
                        <button className="link" onClick={() => setEditing(a)}>Edit contact</button>
                        <button className="link" onClick={() => setConfirming({ id: a.id, action: 'reset' })}>Reset password</button>
                        <button className="link danger-link" onClick={() => setConfirming({ id: a.id, action: 'deactivate' })}>Deactivate</button>
                      </>
                    ) : (
                      <button className="link" disabled={busy} onClick={() => setActive.mutate({ id: a.id, active: true })}>Reactivate</button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </section>
  )
}

function AddAdmin({ onCancel, onCreated }: { onCancel: () => void; onCreated: (c: Credentials) => void }) {
  const [username, setUsername] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const create = useMutation({
    mutationFn: () => api<Credentials>('/api/admins', 'POST', { username, display_name: name, phone }),
    onSuccess: onCreated,
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    create.mutate()
  }

  return (
    <form className="card add-admin" onSubmit={submit}>
      <div>
        <h2>Add an admin</h2>
        <p className="muted small">
          You'll get a temporary password to send them. They'll choose their own the first time they sign in.
        </p>
      </div>
      <label>
        Username
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value.toLowerCase())}
          placeholder="e.g. jamie"
          autoComplete="off"
          autoFocus
          required
          minLength={3}
          maxLength={32}
          pattern="[a-z0-9][a-z0-9._\-]{2,31}"
          title="3–32 characters: letters, numbers, dots, dashes or underscores"
        />
      </label>
      <div className="row">
        <label className="grow">
          Name (optional)
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Jamie Park" maxLength={60} autoComplete="off" />
        </label>
        <label className="grow">
          Phone (optional)
          <input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="404-555-1234" autoComplete="off" />
        </label>
      </div>
      <p className="hint">With a phone number they can be picked as a ride's on-site POC.</p>
      {create.error && <p className="error small">{create.error.message}</p>}
      <div className="actions">
        <button type="submit" disabled={create.isPending}>{create.isPending ? 'Creating…' : 'Create admin'}</button>
        <button type="button" className="link" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}

function CredentialsCard({ creds, onDone }: { creds: Credentials; onDone: () => void }) {
  const [copied, setCopied] = useState(false)
  const message = `Journey Rides admin site\nUsername: ${creds.username}\nTemporary password: ${creds.temporary_password}\n${window.location.origin}/login`

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="card creds-card">
      <div>
        <h2>{creds.reset ? `New temporary password for ${creds.username}` : `${creds.username} can now sign in`}</h2>
        <p className="muted small">
          Send this to them privately. It's shown only once. They'll be asked to choose their own password when they sign
          in{creds.reset ? ', and any devices they were signed in on have been signed out' : ''}.
        </p>
      </div>
      <dl className="creds">
        <dt>Username</dt>
        <dd><code>{creds.username}</code></dd>
        <dt>Temporary password</dt>
        <dd><code className="secret">{creds.temporary_password}</code></dd>
      </dl>
      <div className="actions">
        <button className="secondary" onClick={copy}><CopyIcon size={16} /> {copied ? 'Copied' : 'Copy sign-in details'}</button>
        <button onClick={onDone}>Done</button>
      </div>
    </div>
  )
}

export function ContactFields({ name, phone, isPoc, setName, setPhone, setIsPoc }: {
  name: string
  phone: string
  isPoc: boolean
  setName: (v: string) => void
  setPhone: (v: string) => void
  setIsPoc: (v: boolean) => void
}) {
  return (
    <>
      <label>
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Jamie Park" maxLength={60} autoComplete="name" />
      </label>
      <label>
        Phone
        <input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="404-555-1234" autoComplete="tel" />
      </label>
      <label className="checkbox">
        <input type="checkbox" checked={isPoc} onChange={(e) => setIsPoc(e.target.checked)} />
        Show in the on-site POC list
      </label>
      {isPoc && (
        <p className="hint">
          {phone.trim()
            ? `Picked as POC, the posts say "Onsite POC: ${name.trim() || 'Name'}, ${phone.trim()}".`
            : 'Add a phone number to appear in the list.'}
        </p>
      )}
    </>
  )
}

function EditContact({ admin, onClose, onSaved }: { admin: AdminRow; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(admin.display_name ?? '')
  const [phone, setPhone] = useState(admin.phone ?? '')
  const [isPoc, setIsPoc] = useState(admin.is_poc)
  const save = useMutation({
    mutationFn: () => api(`/api/admins/${admin.id}/profile`, 'PUT', { display_name: name, phone, is_poc: isPoc }),
    onSuccess: onSaved,
  })
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form
        className="modal card"
        role="dialog"
        aria-label={`Contact details for ${admin.username}`}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate()
        }}
      >
        <h2>{admin.is_you ? 'Your contact details' : `Contact details · ${admin.username}`}</h2>
        <ContactFields name={name} phone={phone} isPoc={isPoc} setName={setName} setPhone={setPhone} setIsPoc={setIsPoc} />
        {save.error && <p className="error small">{save.error.message}</p>}
        <div className="row tight modal-foot">
          <button type="button" className="secondary" onClick={onClose}>Cancel</button>
          <button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </div>
  )
}
