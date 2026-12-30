import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api } from '../api'
import { fmtDateTime, STATE_LABELS, toEasternInput } from '../format'
import type { Post, State } from '../types'
import AutoTextarea from './AutoTextarea'
import { TrashIcon } from './Icons'

// What the bot lets you change in each state (see announcement_service.EDITABLE)
const EDITABLE: Record<State, { send: boolean; end: boolean }> = {
  scheduled: { send: true, end: true },
  sent: { send: false, end: true },
  closed: { send: false, end: false },
}

const CLOSED_LINE =
  '🔒 Requests for this announcement have closed. If you need to drop or request any necessary changes, please text in #rides-logistics.'

export function relative(iso: string): string {
  const diff = new Date(iso).getTime() - Date.now()
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
  const mins = Math.round(diff / 60000)
  if (Math.abs(mins) < 60) return rtf.format(mins, 'minute')
  const hours = Math.round(mins / 60)
  if (Math.abs(hours) < 24) return rtf.format(hours, 'hour')
  return rtf.format(Math.round(hours / 24), 'day')
}

/** The bot's line under the title on a signup post */
export function closeLine(endAt: string): string {
  return new Date(endAt) <= new Date() ? CLOSED_LINE : `⏳ Requests close ${relative(endAt)}`
}

export function DiscordFrame({ when, children }: { when: ReactNode; children: ReactNode }) {
  return (
    <div className="dc-message">
      <div className="dc-avatar">JR</div>
      <div className="dc-main">
        <div className="dc-header">
          <span className="dc-name">Journey Rides</span>
          <span className="dc-bot">APP</span>
          <span className="dc-time">{when}</span>
        </div>
        {children}
      </div>
    </div>
  )
}

export function DiscordButtons({ closed }: { closed: boolean }) {
  return (
    <div className="dc-buttons">
      {!closed && <span className="dc-btn primary">Request Ride</span>}
      <span className="dc-btn success">I'm a Driver</span>
      <span className="dc-btn danger">Withdraw</span>
    </div>
  )
}

/** Save / discard bar shown under a card once it has unsaved edits */
export function UnsavedBar({ note, error, pending, onDiscard, children }: {
  note?: ReactNode
  error?: Error | null
  pending: boolean
  onDiscard: () => void
  children: ReactNode
}) {
  return (
    <div className="post-edit-actions">
      {note && <p className="muted small">{note}</p>}
      {error && <p className="error small">{error.message}</p>}
      <div className="actions">
        {children}
        <button className="link" onClick={onDiscard} disabled={pending}>Discard</button>
      </div>
    </div>
  )
}

type Props = {
  post: Post
  label?: string
  /** Show the delete button (default true) */
  deletable?: boolean
  /** Weekly posts can also be saved back into their template */
  allowTemplate?: boolean
  footer?: ReactNode
}

type Draft = { title: string; content: string; send_at: string; end_at: string }

const fromPost = (p: Post): Draft => ({
  title: p.title,
  content: p.content,
  send_at: toEasternInput(p.send_at),
  end_at: toEasternInput(p.end_at),
})

export function deleteMessage(post: { title: string; state: State }): string {
  return post.state === 'scheduled'
    ? `Delete "${post.title}"? It won't be posted.`
    : `Delete "${post.title}"? This removes the Discord post, its admin dashboard and every signup. It can't be undone.`
}

export default function DiscordPost({ post, label, allowTemplate, footer, deletable = true }: Props) {
  const qc = useQueryClient()
  const original = fromPost(post)
  const [draft, setDraft] = useState<Draft>(original)
  const [saved, setSaved] = useState<string | null>(null)
  const can = EDITABLE[post.state]

  const changes: Partial<Draft> = {}
  if (draft.title !== original.title) changes.title = draft.title
  if (draft.content !== original.content) changes.content = draft.content
  if (can.send && draft.send_at !== original.send_at) changes.send_at = draft.send_at
  if (can.end && draft.end_at !== original.end_at) changes.end_at = draft.end_at
  const dirty = Object.keys(changes).length > 0

  // Pick up changes made elsewhere (refetches, e.g. a new POC): fields that
  // haven't been edited here take the new value, edited ones are kept.
  const key = [post.title, post.content, post.send_at, post.end_at].join('\u0000')
  const lastServer = useRef(original)
  useEffect(() => {
    const prev = lastServer.current
    const next = fromPost(post)
    lastServer.current = next
    setDraft((d) => {
      const merged = { ...d }
      for (const k of Object.keys(next) as (keyof Draft)[]) if (d[k] === prev[k]) merged[k] = next[k]
      return merged
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const save = useMutation({
    mutationFn: async (asTemplate: boolean) => {
      if (dirty) await api(`/api/announcements/${post.id}`, 'PATCH', changes)
      if (asTemplate) {
        await api(`/api/templates/from-post/${post.id}`, 'PUT', {
          title: draft.title,
          content: draft.content,
          send_at: draft.send_at,
          end_at: draft.end_at,
        })
      }
      return asTemplate
    },
    onSuccess: async (asTemplate) => {
      await qc.invalidateQueries({ queryKey: ['section'] })
      qc.invalidateQueries({ queryKey: ['announcement', post.id] })
      qc.invalidateQueries({ queryKey: ['shortfall'] })
      setSaved(asTemplate ? 'Saved for this week and as the template for future weeks.' : 'Saved.')
    },
  })

  const remove = useMutation({
    mutationFn: () => api(`/api/announcements/${post.id}`, 'DELETE'),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['section'] })
      qc.invalidateQueries({ queryKey: ['shortfall'] })
      qc.invalidateQueries({ queryKey: ['availability'] })
    },
  })
  const cancelled = !!post.cancelled_at

  const set = (k: keyof Draft, v: string) => {
    setSaved(null)
    setDraft((d) => ({ ...d, [k]: v }))
  }

  const when = can.send ? (
    <label className="dc-inline-time">
      Posts
      <input type="datetime-local" value={draft.send_at} onChange={(e) => set('send_at', e.target.value)} />
      ET
    </label>
  ) : (
    `Posted ${fmtDateTime(post.send_at)}`
  )

  return (
    <div className={`post-card state-${post.state} ${cancelled ? 'cancelled' : ''} ${dirty ? 'dirty' : ''}`}>
      <div className="post-head">
        <div>
          {label && <strong>{label}</strong>}
          {cancelled ? (
            <span className="badge state-cancelled" title={post.cancelled_by ? `Cancelled by ${post.cancelled_by}` : undefined}>Cancelled</span>
          ) : (
            <span className={`badge state-${post.state}`}>{STATE_LABELS[post.state]}</span>
          )}
          {dirty && <span className="badge warn-badge">Unsaved</span>}
        </div>
        {deletable && (
          <button
            className="icon-button"
            title="Delete this announcement"
            aria-label="Delete this announcement"
            disabled={remove.isPending}
            onClick={() => window.confirm(deleteMessage(post)) && remove.mutate()}
          >
            <TrashIcon size={16} />
          </button>
        )}
      </div>
      {remove.error && <p className="error small">{remove.error.message}</p>}

      <DiscordFrame when={when}>
        <input
          className="dc-title-input"
          value={draft.title}
          maxLength={256}
          onChange={(e) => set('title', e.target.value)}
          aria-label="Title"
        />

        {cancelled ? (
          <div className="dc-line"><strong>❌ This ride has been cancelled.</strong>{post.cancel_reason ? ` ${post.cancel_reason}` : ''}</div>
        ) : post.reactable &&
          (can.end ? (
            <label className="dc-inline-time">
              ⏳ Requests close
              <input type="datetime-local" value={draft.end_at} onChange={(e) => set('end_at', e.target.value)} />
              ET
            </label>
          ) : (
            <div className="dc-line">{closeLine(post.end_at)}</div>
          ))}

        <AutoTextarea
          className="dc-body-input"
          value={draft.content}
          maxLength={4000}
          onChange={(e) => set('content', e.target.value)}
          aria-label="Body"
        />

        {!post.reactable && can.end && !cancelled && (
          <label className="dc-inline-time">
            Ends
            <input type="datetime-local" value={draft.end_at} onChange={(e) => set('end_at', e.target.value)} />
            ET
          </label>
        )}

        {post.reactable && !cancelled && <DiscordButtons closed={post.state === 'closed'} />}
      </DiscordFrame>

      {dirty && (
        <UnsavedBar
          note={post.state !== 'scheduled' ? 'Saving edits the message in Discord.' : undefined}
          error={save.error}
          pending={save.isPending}
          onDiscard={() => { setDraft(original); save.reset() }}
        >
          <button onClick={() => save.mutate(false)} disabled={save.isPending}>
            {allowTemplate ? 'Save for this week' : 'Save'}
          </button>
          {allowTemplate && (
            <button className="secondary" onClick={() => save.mutate(true)} disabled={save.isPending}>
              Save as template too
            </button>
          )}
        </UnsavedBar>
      )}
      {saved && !dirty && <p className="success small">{saved}</p>}
      {footer && <div className="post-footer">{footer}</div>}
    </div>
  )
}
