import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { api } from '../api'
import type { Template } from '../types'
import AutoTextarea from './AutoTextarea'
import { DiscordButtons, DiscordFrame, UnsavedBar } from './DiscordPost'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const SLOT_LABELS = { open: 'Signup post', reminder: 'Reminder', recap: 'Recap' }
const FIELDS = ['title', 'body', 'send_offset_days', 'send_time', 'end_offset_days', 'end_time'] as const

function dayLabel(rideWeekday: number, offset: number): string {
  const day = DAYS[(((rideWeekday + offset) % 7) + 7) % 7]
  if (offset === 0) return `${day} (ride day)`
  if (offset < 0) return `${day}, ${-offset} day${offset === -1 ? '' : 's'} before`
  return `${day}, ${offset} day${offset === 1 ? '' : 's'} after`
}

function When({ rideWeekday, day, time, onDay, onTime }: {
  rideWeekday: number
  day: number
  time: string
  onDay: (n: number) => void
  onTime: (t: string) => void
}) {
  const options = Array.from({ length: 10 }, (_, i) => i - 8) // 8 days before … 1 day after
  return (
    <>
      <select value={day} onChange={(e) => onDay(Number(e.target.value))}>
        {options.map((n) => <option key={n} value={n}>{dayLabel(rideWeekday, n)}</option>)}
      </select>
      <input type="time" value={time} onChange={(e) => onTime(e.target.value)} />
    </>
  )
}

export default function TemplateCard({ template, rideWeekday }: { template: Template; rideWeekday: number }) {
  const qc = useQueryClient()
  const [draft, setDraft] = useState(template)
  const [saved, setSaved] = useState(false)
  const set = <K extends keyof Template>(k: K, v: Template[K]) => {
    setSaved(false)
    setDraft((d) => ({ ...d, [k]: v }))
  }
  const dirty = FIELDS.some((k) => draft[k] !== template[k])

  const key = FIELDS.map((k) => template[k]).join('\u0000')
  useEffect(() => {
    if (!dirty) setDraft(template)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const save = useMutation({
    mutationFn: () =>
      api(`/api/templates/${template.type}/${template.slot}`, 'PUT', Object.fromEntries(FIELDS.map((k) => [k, draft[k]]))),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['section'] })
      setSaved(true)
    },
  })

  return (
    <div className={`post-card ${dirty ? 'dirty' : ''}`}>
      <div className="post-head">
        <div>
          <strong>{SLOT_LABELS[template.slot]}</strong>
          {dirty && <span className="badge warn-badge">Unsaved</span>}
        </div>
      </div>
      <DiscordFrame
        when={
          <span className="dc-inline-time">
            Posts
            <When rideWeekday={rideWeekday} day={draft.send_offset_days} time={draft.send_time}
              onDay={(n) => set('send_offset_days', n)} onTime={(t) => set('send_time', t)} />
          </span>
        }
      >
        <input className="dc-title-input" value={draft.title} onChange={(e) => set('title', e.target.value)} aria-label="Title" />
        <span className="dc-inline-time">
          {template.reactable ? '⏳ Requests close' : 'Ends'}
          <When rideWeekday={rideWeekday} day={draft.end_offset_days} time={draft.end_time}
            onDay={(n) => set('end_offset_days', n)} onTime={(t) => set('end_time', t)} />
        </span>
        <AutoTextarea className="dc-body-input" value={draft.body} onChange={(e) => set('body', e.target.value)} aria-label="Body" />
        {template.reactable && <DiscordButtons closed={false} />}
      </DiscordFrame>
      {dirty && (
        <UnsavedBar
          note={<><code>{'{date}'}</code> becomes the ride date (e.g. Fri 01/09) and <code>{'{poc}'}</code> the week's on-site POC. Applies to weeks created from now on.</>}
          error={save.error}
          pending={save.isPending}
          onDiscard={() => { setDraft(template); save.reset() }}
        >
          <button onClick={() => save.mutate()} disabled={save.isPending}>Save template</button>
        </UnsavedBar>
      )}
      {saved && !dirty && <p className="success small">Template saved.</p>}
      {template.updated_by && !dirty && !saved && <p className="muted small">Last edited by {template.updated_by}</p>}
    </div>
  )
}
