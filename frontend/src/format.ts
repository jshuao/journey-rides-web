import type { AfterService, Category, State } from './types'

export const SCHOOLS = ['GT', 'Emory', 'GSU'] as const
const TZ = 'America/New_York'

export const CATEGORY_LABELS: Record<Category, string> = {
  F: 'Friday PM',
  S: 'Sunday Service',
  E: 'Special Event',
}

export const AFTER_SERVICE_LABELS: Record<AfterService, string> = {
  F: 'Food',
  R: 'Return to campus',
  N: 'No preference',
}

export const STATE_LABELS: Record<State, string> = {
  scheduled: 'Scheduled',
  sent: 'Open',
  closed: 'Closed',
}

export function categoryLabel(c: Category | null): string {
  return c ? CATEGORY_LABELS[c] : 'Announcement'
}

/** "Fri, Jan 9, 3:30 PM ET" */
export function fmtDateTime(iso: string): string {
  return (
    new Date(iso).toLocaleString('en-US', {
      timeZone: TZ,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }) + ' ET'
  )
}

/** "Fri, Jan 9" for a plain YYYY-MM-DD date */
export function fmtDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
}

/** UTC ISO -> "YYYY-MM-DDTHH:MM" in Eastern, for <input type="datetime-local">.
 *  The bot reads offset-less times as Eastern, like the slash commands. */
export function toEasternInput(iso: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(iso))
      .map((p) => [p.type, p.value]),
  )
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`
}

/** Today's date in Eastern as YYYY-MM-DD */
export function todayEastern(): string {
  return toEasternInput(new Date().toISOString()).slice(0, 10)
}
