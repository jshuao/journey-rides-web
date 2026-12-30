import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api'
import { useMe, type Me } from '../auth'
import { ContactFields } from './Admins'

export default function Account() {
  const me = useMe()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const firstTime = !!me.data?.must_change_password
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [mismatch, setMismatch] = useState(false)

  const change = useMutation({
    mutationFn: () => api('/api/auth/password', 'POST', { current, new: next }),
    onSuccess: async () => {
      setCurrent('')
      setNext('')
      setRepeat('')
      if (firstTime) {
        await qc.invalidateQueries({ queryKey: ['me'] })
        navigate('/', { replace: true })
      }
    },
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setMismatch(next !== repeat)
    if (next === repeat) change.mutate()
  }

  return (
    <section>
      <header className="page-title">
        <h1>{firstTime ? `Welcome, ${me.data?.username}` : 'Account'}</h1>
        <p>
          {firstTime
            ? "You signed in with a temporary password. Choose your own password to get started."
            : `Signed in as ${me.data?.username}`}
        </p>
      </header>
      {!firstTime && me.data && <ContactCard me={me.data} />}
      <form className="card narrow" onSubmit={submit}>
        <h2>{firstTime ? 'Set your password' : 'Change password'}</h2>
        <label>
          {firstTime ? 'Temporary password' : 'Current password'}
          <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
        </label>
        <label>
          New password (at least 10 characters)
          <input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={10} required />
        </label>
        <label>
          Repeat new password
          <input type="password" value={repeat} onChange={(e) => setRepeat(e.target.value)} autoComplete="new-password" required />
        </label>
        {mismatch && <p className="error">New passwords don't match.</p>}
        {change.error && <p className="error">{change.error.message}</p>}
        {change.isSuccess && <p className="success">Password changed. Other devices were signed out.</p>}
        <button type="submit" disabled={change.isPending}>{firstTime ? 'Set password and continue' : 'Change password'}</button>
      </form>
    </section>
  )
}

function ContactCard({ me }: { me: Me }) {
  const qc = useQueryClient()
  const [name, setName] = useState(me.display_name ?? '')
  const [phone, setPhone] = useState(me.phone ?? '')
  const [isPoc, setIsPoc] = useState(me.is_poc)
  const save = useMutation({
    mutationFn: () => api(`/api/admins/${me.id}/profile`, 'PUT', { display_name: name, phone, is_poc: isPoc }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['me'] })
      qc.invalidateQueries({ queryKey: ['pocs'] })
      qc.invalidateQueries({ queryKey: ['admins'] })
    },
  })
  const dirty = name !== (me.display_name ?? '') || phone !== (me.phone ?? '') || isPoc !== me.is_poc

  return (
    <form
      className="card narrow"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate()
      }}
    >
      <h2>Contact details</h2>
      <ContactFields name={name} phone={phone} isPoc={isPoc} setName={setName} setPhone={setPhone} setIsPoc={setIsPoc} />
      {save.error && <p className="error">{save.error.message}</p>}
      {save.isSuccess && !dirty && <p className="success">Saved.</p>}
      <button type="submit" disabled={save.isPending || !dirty}>Save contact details</button>
    </form>
  )
}
