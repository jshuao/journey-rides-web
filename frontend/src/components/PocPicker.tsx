import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import type { Poc } from '../types'

const OTHER = '__other__'

export function usePocs() {
  return useQuery({ queryKey: ['pocs'], queryFn: () => api<Poc[]>('/api/pocs'), refetchInterval: false })
}

/** Choose the on-site POC from admins who have a phone number, or type one in. */
export default function PocPicker({ value, onChange, label = 'Onsite POC', stacked = false }: {
  value: string
  onChange: (v: string) => void
  label?: string
  /** Label above the dropdown, like the other fields in a form row */
  stacked?: boolean
}) {
  const pocs = usePocs()
  const options = pocs.data ?? []
  const listed = options.some((p) => p.label === value)
  const [typing, setTyping] = useState(false)
  const other = typing || (!!value && !listed)
  const selected = other ? OTHER : value

  return (
    <div className={`poc-picker ${stacked ? 'stacked' : ''}`}>
      <label className={stacked ? undefined : 'inline-label'}>
        {label}
        <select
          value={selected}
          onChange={(e) => {
            const v = e.target.value
            if (v === OTHER) {
              setTyping(true)
              if (listed) onChange('')
            } else {
              setTyping(false)
              onChange(v)
            }
          }}
        >
          <option value="">TBD</option>
          {options.map((p) => <option key={p.id} value={p.label}>{p.label}</option>)}
          <option value={OTHER}>Someone else…</option>
        </select>
      </label>
      {other && (
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Name, phone"
          aria-label={`${label} (typed)`}
          autoFocus={typing}
        />
      )}
      {pocs.data && options.length === 0 && (
        <span className="muted small">
          No one's in the list yet. Add a phone number on <Link to="/account">Account</Link> or <Link to="/admins">Admins</Link>.
        </span>
      )}
    </div>
  )
}
