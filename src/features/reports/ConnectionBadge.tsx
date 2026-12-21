import { useTranslation } from 'react-i18next'
import { cn } from '@/utils/cn'
import type { ConnectionSource } from './reportConnection'

const SOURCE_CLS: Record<string, string> = {
  local: 'bg-light-green text-green',
  chargee: 'bg-light-purple-3 text-dark-purple',
  enode: 'bg-beige-2 text-dark-blue',
  // Reports cached before the three-way split still carry `cloud`.
  cloud: 'bg-light-purple-3 text-dark-purple',
}

/** Local / Chargee cloud / Enode cloud pill, shared by every device report. */
export function ConnectionBadge({ source }: { source: ConnectionSource }) {
  const { t } = useTranslation()
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-11 font-bold',
        SOURCE_CLS[source] ?? SOURCE_CLS.cloud,
      )}
    >
      {t(`reports.connection.${source}`)}
    </span>
  )
}
