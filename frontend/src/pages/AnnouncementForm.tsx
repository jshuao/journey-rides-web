import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { useBotStatus } from '../components/BotBanner'
import { sectionPath } from './Announcements'
import { CATEGORY_LABELS, STATE_LABELS, toEasternInput } from '../format'
import type { Announcement, Category, State } from '../types'

type Form = {
  title: string
  content: string
  reactable: boolean
  content_category: Category | ''
  send_at: string
  end_at: string
  ride_date: string
}

const EMPTY: Form = {
  title: '',
  content: '',
  reactable: true,
  content_category: 'F',
  send_at: '',
  end_at: '',
  ride_date: '',
}

// What the bot lets you change in each state
const EDITABLE: Record<State, (keyof Form)[]> = {
  scheduled: ['title', 'content', 'reactable', 'content_category', 'send_at', 'end_at', 'ride_date'],
  sent: ['title', 'content', 'content_category', 'end_at'],
  closed: ['title', 'content', 'content_category'],
}

function fromAnnouncement(a: Announcement): Form {
  return {
    title: a.title,
    content: a.content,
    reactable: a.reactable,
    content_category: a.content_category ?? '',
    send_at: toEasternInput(a.send_at),
    end_at: toEasternInput(a.end_at),
    ride_date: a.ride_date ?? '',
  }
}

function toPayload(f: Form, keys: (keyof Form)[]) {
  const out: Record<string, unknown> = {}
  for (const k of keys) {
    if (k === 'content_category') out[k] = f.reactable ? f.content_category || null : null
    else if (k === 'ride_date') out[k] = f.reactable && f.ride_date ? f.ride_date : null
    else out[k] = f[k]
  }
  return out
}

function rideDateProblem(f: Form): string | null {
  if (!f.reactable || !f.ride_date) return null
  const [y, m, d] = f.ride_date.split('-').map(Number)
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay() // 0 Sun … 5 Fri
  if (f.content_category === 'E') return "Special Event announcements can't have a ride date."
  if (f.content_category === 'F' && weekday !== 5) return 'A Friday PM ride date must be a Friday.'
  if (f.content_category === 'S' && weekday !== 0) return 'A Sunday Service ride date must be a Sunday.'
  return null
}

export default function AnnouncementForm() {
  const { id } = useParams()
  const editing = Boolean(id)
  const navigate = useNavigate()
  const qc = useQueryClient()
  const bot = useBotStatus()
  const botDown = !!bot.data && !(bot.data.online && bot.data.discord_ready)

  const existing = useQuery({
    queryKey: ['announcement', id],
    queryFn: () => api<Announcement>(`/api/announcements/${id}`),
    enabled: editing,
    refetchInterval: false,
  })

  const [params] = useSearchParams()
  const presetCategory = params.get('category') as Category | null
  const [form, setForm] = useState<Form>(() =>
    presetCategory && ['F', 'S', 'E'].includes(presetCategory) ? { ...EMPTY, content_category: presetCategory } : EMPTY,
  )
  const [original, setOriginal] = useState<Form | null>(null)
  useEffect(() => {
    if (existing.data && !original) {
      const f = fromAnnouncement(existing.data)
      setForm(f)
      setOriginal(f)
    }
  }, [existing.data, original])

  const state = existing.data?.state
  const editable = new Set<keyof Form>(state ? EDITABLE[state] : EDITABLE.scheduled)
  const locked = (k: keyof Form) => editing && !editable.has(k)

  const save = useMutation({
    mutationFn: async () => {
      if (!editing) {
        const keys = Object.keys(EMPTY) as (keyof Form)[]
        return api<{ id: string }>('/api/announcements', 'POST', toPayload(form, keys))
      }
      const changed = (Object.keys(form) as (keyof Form)[]).filter(
        (k) => editable.has(k) && original && form[k] !== original[k],
      )
      // Turning signups off clears the category too
      if (changed.includes('reactable') && !changed.includes('content_category')) changed.push('content_category')
      if (changed.length > 0) await api(`/api/announcements/${id}`, 'PATCH', toPayload(form, changed))
      return { id: id! }
    },
    onSuccess: ({ id: savedId }) => {
      qc.invalidateQueries({ queryKey: ['announcements'] })
      qc.invalidateQueries({ queryKey: ['section'] })
      qc.invalidateQueries({ queryKey: ['announcement', savedId] })
      qc.invalidateQueries({ queryKey: ['shortfall'] })
      navigate(`/announcements/${savedId}`)
    },
  })

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }))
  const problem = rideDateProblem(form)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!problem) save.mutate()
  }

  if (editing && existing.isPending) return <p className="muted">Loading…</p>
  if (editing && existing.error) return <p className="error">{existing.error.message}</p>

  return (
    <section>
      <p className="back-link"><Link to={editing ? `/announcements/${id}` : sectionPath(form.content_category || null)}>← Back</Link></p>
      <h1>{editing ? 'Edit announcement' : 'New announcement'}</h1>
      {editing && state && state !== 'scheduled' && (
        <p className="muted">
          This announcement is {STATE_LABELS[state].toLowerCase()}, so only{' '}
          {state === 'sent' ? 'the text, category and close time' : 'the text and category'} can change. Changes
          update the Discord post.
        </p>
      )}

      <form className="card form-card" onSubmit={submit}>
        <label>
          Title
          <input value={form.title} onChange={(e) => set('title', e.target.value)} maxLength={256} required disabled={locked('title')} />
        </label>
        <label>
          Body
          <textarea
            value={form.content}
            onChange={(e) => set('content', e.target.value)}
            rows={8}
            maxLength={4000}
            required
            disabled={locked('content')}
          />
        </label>

        <label className="checkbox">
          <input type="checkbox" checked={form.reactable} onChange={(e) => set('reactable', e.target.checked)} disabled={locked('reactable')} />
          Takes signups (driver / rider buttons and an admin dashboard)
        </label>

        {form.reactable && (
          <div className="row">
            <label>
              Category
              <select
                value={form.content_category}
                onChange={(e) => set('content_category', e.target.value as Category)}
                disabled={locked('content_category')}
              >
                {(Object.keys(CATEGORY_LABELS) as Category[]).map((c) => (
                  <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>
                ))}
              </select>
            </label>
            <label>
              Ride date (optional)
              <input type="date" value={form.ride_date} onChange={(e) => set('ride_date', e.target.value)} disabled={locked('ride_date')} />
              <span className="hint">Auto-registers the drivers scheduled for that ride when it posts.</span>
            </label>
          </div>
        )}
        {problem && <p className="error">{problem}</p>}

        <div className="row">
          <label>
            Posts at (Eastern)
            <input type="datetime-local" value={form.send_at} onChange={(e) => set('send_at', e.target.value)} required disabled={locked('send_at')} />
          </label>
          <label>
            {form.reactable ? 'Signups close at (Eastern)' : 'Ends at (Eastern)'}
            <input type="datetime-local" value={form.end_at} onChange={(e) => set('end_at', e.target.value)} required disabled={locked('end_at')} />
          </label>
        </div>

        {save.error && <p className="error">{save.error.message}</p>}
        <div className="actions">
          <button type="submit" disabled={save.isPending || botDown}>
            {save.isPending ? 'Saving…' : editing ? 'Save changes' : 'Schedule announcement'}
          </button>
          {botDown && <span className="muted small">The bot is offline, so this can't be saved right now.</span>}
        </div>
      </form>
    </section>
  )
}
