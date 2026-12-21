import { useTranslation } from 'react-i18next'
import { ArrowPathIcon, ExclamationTriangleIcon, MagnifyingGlassIcon } from '@heroicons/react/24/outline'
import { Spinner } from '@/components/common/Spinner'
import { fmtDateTime } from '@/utils/format'
import { cn } from '@/utils/cn'
import type { SparkyLookupStatus } from './useSparkyLookup'

export type ActivationMode = 'group' | 'lookup'

interface Props {
  mode: ActivationMode
  onModeChange: (mode: ActivationMode) => void
  /** Shipped Sparkies in the selected date range. */
  total: number
  /** Of those, never looked up. */
  unseen: number
  /** Of those, looked up but not linked to an address. */
  notLinked: number
  status: SparkyLookupStatus
  progress: { done: number; total: number }
  failed: number
  error: unknown
  checkedAt: string | null
  /** Look up the unseen Sparkies, or with `recheck` also the not-linked ones. */
  onLookup: (recheck?: boolean) => void
  onCancel: () => void
}

const chip = (active: boolean, disabled?: boolean) =>
  cn(
    'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-12 font-semibold transition-colors',
    active
      ? 'bg-dark-purple text-white'
      : 'border border-beige-2 bg-white text-text-gray hover:bg-light-purple-3 hover:text-dark-purple',
    disabled && 'cursor-not-allowed opacity-40',
  )

/**
 * Where activation comes from: the selected group's addresses, or (Admin and
 * Support only) a per-Sparky lookup for orders whose Sparkies aren't in a
 * group. The lookup only runs on click, for the Sparkies in the date range.
 */
export function ActivationSourceBar({
  mode,
  onModeChange,
  total,
  unseen,
  notLinked,
  status,
  progress,
  failed,
  error,
  checkedAt,
  onLookup,
  onCancel,
}: Props) {
  const { t } = useTranslation()
  const running = status === 'running'
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-13 font-semibold text-text-gray">{t('orders.activationFrom')}</span>
        {(['group', 'lookup'] as const).map((m) => (
          <button
            key={m}
            type="button"
            className={chip(mode === m, running)}
            disabled={running}
            onClick={() => onModeChange(m)}
          >
            {t(`orders.activationMode_${m}`)}
          </button>
        ))}

        {mode === 'lookup' && (
          <span className="ml-1 inline-flex flex-wrap items-center gap-2 text-12 text-text-gray">
            {running ? (
              <>
                <Spinner className="size-3.5" />
                {t('orders.lookupRunning', { done: progress.done, total: progress.total })}
                <button type="button" className="btn-ghost text-12" onClick={onCancel}>
                  {t('common.cancel')}
                </button>
              </>
            ) : (
              <>
                {unseen > 0 ? (
                  <>
                    <button type="button" className="btn-primary py-1 text-12" onClick={() => onLookup()}>
                      <MagnifyingGlassIcon className="size-4" />
                      {t('orders.lookupRun', { count: unseen })}
                    </button>
                    {unseen < total && <span>{t('orders.lookupPartial', { done: total - unseen, total })}</span>}
                  </>
                ) : total > 0 ? (
                  <>
                    <span>
                      {t('orders.lookupAllDone', { count: total })}
                      {checkedAt ? ` · ${t('orders.assetsCheckedAt', { time: fmtDateTime(checkedAt) })}` : ''}
                    </span>
                    {notLinked > 0 && (
                      <button type="button" className="btn-ghost py-1 text-12" onClick={() => onLookup(true)}>
                        <ArrowPathIcon className="size-4" />
                        {t('orders.lookupRecheck', { count: notLinked })}
                      </button>
                    )}
                  </>
                ) : (
                  <span>{t('orders.lookupNothing')}</span>
                )}
              </>
            )}
          </span>
        )}
      </div>
      {mode === 'lookup' && <p className="text-12 text-text-gray">{t('orders.lookupHint')}</p>}
      {mode === 'lookup' && failed > 0 && !running && (
        <p className="flex items-center gap-2 rounded-xl bg-yellow/15 px-3 py-2 text-13 text-dark-blue">
          <ExclamationTriangleIcon className="size-4 shrink-0" />
          {t('orders.lookupFailed', { count: failed })}
        </p>
      )}
      {mode === 'lookup' && status === 'error' && (
        <p className="rounded-xl bg-red/10 px-3 py-2 text-13 text-red">
          {(error as any)?.response?.data?.message || (error as any)?.message || t('common.error')}
        </p>
      )}
    </div>
  )
}
