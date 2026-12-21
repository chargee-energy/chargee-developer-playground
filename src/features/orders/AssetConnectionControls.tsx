import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowPathIcon, BoltIcon, ChevronDownIcon, ExclamationTriangleIcon } from '@heroicons/react/24/outline'
import { Spinner } from '@/components/common/Spinner'
import { fmtDateTime } from '@/utils/format'
import { cn } from '@/utils/cn'
import {
  ASSET_SOURCES,
  assetCheckRequests,
  type AssetCheckResult,
  type AssetScope,
  type AssetSource,
} from './assetConnections'
import type { AssetCheckStatus } from './useAssetCheck'

interface Props {
  /** Whether a check can run (a group, or Sparky lookup results). */
  hasGroup: boolean
  /** No group: inverters are checked with one request per address (Sparky lookup mode). */
  perAddressInverters?: boolean
  /** Shown when a check can't run yet. */
  unavailableHint?: string
  /** Activated addresses the check would cover. */
  addressCount: number
  scope: AssetScope
  onScopeChange: (scope: AssetScope) => void
  sources: Set<AssetSource>
  onToggleSource: (source: AssetSource) => void
  status: AssetCheckStatus
  progress: { done: number; total: number }
  result?: AssetCheckResult
  error: unknown
  onCheck: () => void
  onCancel: () => void
}

const chip = (active: boolean, disabled?: boolean) =>
  cn(
    'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-13 font-semibold transition-colors',
    active
      ? 'bg-dark-purple text-white'
      : 'border border-beige-2 bg-white text-text-gray hover:bg-light-purple-3 hover:text-dark-purple',
    disabled && 'cursor-not-allowed opacity-40 hover:bg-white hover:text-text-gray',
  )

/**
 * On-demand "asset connected" check for activated addresses, with toggles for
 * which sources and categories count. Nothing loads until the check is clicked.
 * Collapsed by default to one slim row that shows only the check's status.
 */
export function AssetConnectionControls({
  hasGroup,
  perAddressInverters = false,
  unavailableHint,
  addressCount,
  scope,
  onScopeChange,
  sources,
  onToggleSource,
  status,
  progress,
  result,
  error,
  onCheck,
  onCancel,
}: Props) {
  const { t } = useTranslation()
  const running = status === 'running'
  // An "all" result also answers an inverters-only view; not the other way round.
  const covered = !!result && (result.scope === 'all' || scope === 'inverters')
  const [open, setOpen] = useState(false)

  const summary = running
    ? progress.total > 0
      ? t('orders.assetsChecking', {
          done: progress.done,
          total: progress.total,
        })
      : t('orders.assetsCheckingInverters')
    : covered
      ? `${t(`orders.assetsScope_${result!.scope}`)} · ${t('orders.assetsCheckedAt', { time: fmtDateTime(result!.checkedAt) })}`
      : t('orders.assetsNotChecked')

  return (
    <div className={cn('card flex flex-col gap-3', open ? 'p-4' : 'px-5 py-3')}>
      <button
        type="button"
        className="flex w-full items-center gap-2 text-left"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        <ChevronDownIcon className={cn('size-4 text-text-gray transition-transform', !open && '-rotate-90')} />
        <BoltIcon className="size-4 text-text-gray" />
        <span className="text-11 font-bold uppercase tracking-wide text-text-gray">{t('orders.assetsLabel')}</span>
        {!open && (
          <span className="ml-auto inline-flex items-center gap-2 truncate text-12 text-text-gray">
            {running && <Spinner className="size-3.5" />}
            {summary}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {(['inverters', 'all'] as const).map((s) => (
              <button
                key={s}
                type="button"
                className={chip(scope === s, running)}
                disabled={running}
                onClick={() => onScopeChange(s)}
              >
                {t(`orders.assetsScope_${s}`)}
              </button>
            ))}

            {covered && (
              <>
                <span className="mx-1 hidden h-5 w-px bg-beige-2 sm:block" />
                {ASSET_SOURCES.map((s) => (
                  <button key={s} type="button" className={chip(sources.has(s))} onClick={() => onToggleSource(s)}>
                    {t(`orders.assetsSource_${s}`)}
                  </button>
                ))}
              </>
            )}

            <div className="ml-auto flex items-center gap-2">
              {running ? (
                <>
                  <span className="inline-flex items-center gap-2 text-13 text-text-gray">
                    <Spinner className="size-4" />
                    {summary}
                  </span>
                  <button type="button" className="btn-ghost" onClick={onCancel}>
                    {t('common.cancel')}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className={covered ? 'btn-ghost' : 'btn-primary'}
                  disabled={!hasGroup || addressCount === 0}
                  title={!hasGroup ? (unavailableHint ?? t('orders.funnelPickGroup')) : undefined}
                  onClick={onCheck}
                >
                  {covered && <ArrowPathIcon className="size-4" />}
                  {covered ? t('orders.assetsRecheck') : t('orders.assetsCheck')}
                </button>
              )}
            </div>
          </div>

          <p className="text-12 text-text-gray">
            {!hasGroup
              ? (unavailableHint ?? t('orders.assetsPickGroup'))
              : covered
                ? t('orders.assetsCheckedAt', {
                    time: fmtDateTime(result!.checkedAt),
                  }) +
                  (result!.scope === 'all'
                    ? ` · ${t('orders.assetsCheckedAddresses', { count: result!.addressesChecked })}`
                    : '')
                : scope === 'inverters'
                  ? perAddressInverters
                    ? t('orders.assetsCostInvertersPerAddress', { count: addressCount, requests: addressCount })
                    : t('orders.assetsCostInverters', { count: addressCount })
                  : t('orders.assetsCostAll', {
                      count: addressCount,
                      requests: assetCheckRequests(!perAddressInverters, addressCount, 'all'),
                    })}{' '}
            {t('orders.assetsRule')}
          </p>

          {covered && result!.failedRequests > 0 && (
            <p className="flex items-center gap-2 rounded-xl bg-yellow/15 px-3 py-2 text-13 text-dark-blue">
              <ExclamationTriangleIcon className="size-4 shrink-0" />
              {t('orders.assetsFailed', { count: result!.failedRequests })}
            </p>
          )}
          {status === 'error' && (
            <p className="rounded-xl bg-red/10 px-3 py-2 text-13 text-red">
              {(error as any)?.response?.data?.message || (error as any)?.message || t('common.error')}
            </p>
          )}
        </>
      )}
    </div>
  )
}
