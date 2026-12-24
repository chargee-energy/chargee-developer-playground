import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { OrderAccount } from '@/store/orderAuth'

/** Re-renders every minute, for countdowns. */
function useNow() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(id)
  }, [])
  return now
}

const WARN_MS = 60 * 60 * 1000

/** "Expires in 5 h 12 min" / "Expired", for a session's expiry. */
export function useExpiryLabel(account: OrderAccount | null) {
  const { t } = useTranslation()
  const now = useNow()
  if (!account) return { label: '', warn: false }
  if (!account.token || (account.expiresAt != null && account.expiresAt <= now))
    return { label: t('orders.accountExpired'), warn: true }
  if (account.expiresAt == null) return { label: '', warn: false }
  const mins = Math.max(1, Math.round((account.expiresAt - now) / 60_000))
  const h = Math.floor(mins / 60)
  const m = mins % 60
  const left = h ? t('orders.durationHm', { h, m }) : t('orders.durationM', { m })
  return { label: t('orders.expiresIn', { left }), warn: account.expiresAt - now < WARN_MS }
}
