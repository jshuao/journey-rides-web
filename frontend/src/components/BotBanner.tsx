import { useQuery } from '@tanstack/react-query'
import { api } from '../api'
import { useMe } from '../auth'

type BotStatus = { configured: boolean; online: boolean; discord_ready: boolean }

export function useBotStatus() {
  const me = useMe()
  return useQuery({
    enabled: !!me.data && !me.data.must_change_password,
    queryKey: ['bot-status'],
    queryFn: () => api<BotStatus>('/api/bot/status'),
    refetchInterval: 30_000,
  })
}

export default function BotBanner() {
  const { data } = useBotStatus()
  if (!data || (data.online && data.discord_ready)) return null

  const message = !data.configured
    ? "The bot API isn't configured, so actions that post to Discord are unavailable."
    : !data.online
      ? 'The bot is offline. You can still view everything, but actions that post to Discord are unavailable.'
      : 'The bot is running but not connected to Discord yet.'

  return <div className="banner">{message}</div>
}
