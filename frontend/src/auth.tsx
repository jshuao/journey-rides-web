import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { api, ApiError } from './api'

export type Me = {
  id: number
  username: string
  must_change_password: boolean
  display_name: string | null
  phone: string | null
  is_poc: boolean
}

export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: () => api<Me>('/api/auth/me'),
    retry: (count, error) => !(error instanceof ApiError && error.status === 401) && count < 2,
    refetchInterval: false,
  })
}

export function useLogout() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api('/api/auth/logout', 'POST'),
    onSettled: () => qc.clear(),
  })
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const me = useMe()
  const location = useLocation()

  if (me.isPending) return <div className="center muted">Loading…</div>
  if (me.error instanceof ApiError && me.error.status === 401) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }
  if (me.isError) return <div className="center error">Couldn't reach the server.</div>
  // A temporary password has to be replaced before anything else
  if (me.data?.must_change_password && location.pathname !== '/account') return <Navigate to="/account" replace />
  return <>{children}</>
}
