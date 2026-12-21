import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowDownRightIcon, ArrowRightIcon, ArrowUpRightIcon, ChevronDownIcon } from '@heroicons/react/24/outline'
import { ExportCsvButton } from '@/components/common/ExportCsvButton'
import { format } from 'date-fns'
import { cn } from '@/utils/cn'
import { cohortTrend, type OrderCohort } from './orderCohorts'

/** Changes smaller than this (in percentage points) count as flat. */
const FLAT_PP = 0.5

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0)

interface Props {
  cohorts: OrderCohort[]
  hasGroup: boolean
  loading?: boolean
  maturingDays: number
  /** Show the Asset connected column (only once a connected-asset check covers the current scope). */
  showConnected?: boolean
}

/**
 * Weekly order cohorts (by created week) with activation, newest first, so a
 * rising or falling activation rate is visible week over week. Collapsed by
 * default to a single slim row; the trend, CSV export and table sit behind it.
 */
export function OrderCohortTable({ cohorts, hasGroup, loading, maturingDays, showConnected }: Props) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const trend = useMemo(() => (hasGroup ? cohortTrend(cohorts) : null), [cohorts, hasGroup])

  const csvRows = useMemo(
    () =>
      cohorts.map((c) => ({
        week: c.key,
        weekStart: format(c.start, 'yyyy-MM-dd'),
        weekEnd: format(c.end, 'yyyy-MM-dd'),
        orders: c.orders,
        activated: hasGroup ? c.activated : '',
        ...(showConnected ? { assetConnected: c.connected } : {}),
        activationRatePct: hasGroup && c.activationRate != null ? (c.activationRate * 100).toFixed(1) : '',
        maturing: c.maturing ? 'yes' : 'no',
      })),
    [cohorts, hasGroup, showConnected],
  )

  const trendDir =
    trend == null ? null : Math.abs(trend.slopePpPerWeek) < FLAT_PP ? 'flat' : trend.slopePpPerWeek > 0 ? 'up' : 'down'

  return (
    <div className={cn('card', open ? 'p-5' : 'px-5 py-3')}>
      <button
        type="button"
        className="flex w-full items-center gap-2 text-left"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        <ChevronDownIcon className={cn('size-4 text-text-gray transition-transform', !open && '-rotate-90')} />
        <span className="text-11 font-bold uppercase tracking-wide text-text-gray">{t('orders.cohortsTitle')}</span>
      </button>

      {open && (
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <p className="text-12 text-text-gray">{t('orders.cohortsSubtitle', { days: maturingDays })}</p>
          <div className="flex items-center gap-2">
            {hasGroup && (
              <div className="rounded-20 bg-light-purple-3 px-4 py-2" title={t('orders.cohortsTrendHint')}>
                <div className="flex items-baseline gap-1">
                  {trend == null ? (
                    <span className="text-lg font-extrabold text-dark-purple">—</span>
                  ) : (
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 text-lg font-extrabold tabular-nums',
                        trendDir === 'up' ? 'text-green' : trendDir === 'down' ? 'text-red' : 'text-dark-purple',
                      )}
                    >
                      {trendDir === 'up' ? (
                        <ArrowUpRightIcon className="size-4" />
                      ) : trendDir === 'down' ? (
                        <ArrowDownRightIcon className="size-4" />
                      ) : (
                        <ArrowRightIcon className="size-4" />
                      )}
                      {trend.slopePpPerWeek > 0 ? '+' : ''}
                      {trend.slopePpPerWeek.toFixed(1)} {t('orders.cohortsPpPerWeek')}
                    </span>
                  )}
                </div>
                <p className="text-11 font-semibold leading-tight text-dark-purple/70">
                  {trend == null
                    ? t('orders.cohortsTrendNotEnough')
                    : t('orders.cohortsTrendLabel', { count: trend.cohorts })}
                </p>
              </div>
            )}
            <ExportCsvButton rows={csvRows} filename="order-cohorts-weekly.csv" />
          </div>
        </div>
      )}

      {!open ? null : loading ? (
        <p className="mt-3 py-6 text-center text-13 text-text-gray">{t('common.loading')}</p>
      ) : cohorts.length === 0 ? (
        <p className="mt-3 py-6 text-center text-13 text-text-gray">{t('orders.empty')}</p>
      ) : (
        <div className="mt-3 max-h-[28rem] overflow-auto">
          <table className="w-full text-13">
            <thead className="sticky top-0 bg-white">
              <tr className="text-left text-11 uppercase tracking-wide text-text-gray">
                <th className="py-2 pr-3 font-bold">{t('orders.cohortsWeek')}</th>
                <th className="px-2 py-2 text-right font-bold">{t('orders.statTotal')}</th>
                <th className="px-2 py-2 text-right font-bold">{t('orders.statActivated')}</th>
                {showConnected && <th className="px-2 py-2 text-right font-bold">{t('orders.statAssetConnected')}</th>}
                <th className="px-2 py-2 font-bold">{t('orders.cohortsActivationRate')}</th>
              </tr>
            </thead>
            <tbody>
              {cohorts.map((c) => {
                const rate = c.activationRate
                return (
                  <tr key={c.key} className={cn('border-t border-beige-2/60', c.orders === 0 && 'text-text-gray')}>
                    <td className="whitespace-nowrap py-2 pr-3">
                      <span className="font-semibold text-dark-blue">
                        {t('orders.cohortsWeekShort', { week: c.isoWeek })}
                      </span>{' '}
                      <span className="text-text-gray">
                        {format(c.start, 'd MMM')} – {format(c.end, 'd MMM yyyy')}
                      </span>
                      {c.maturing && (
                        <span
                          className="ml-2 rounded-full bg-yellow/20 px-2 py-0.5 text-11 font-bold text-dark-blue"
                          title={t('orders.cohortsMaturingHint', {
                            days: maturingDays,
                          })}
                        >
                          {t('orders.cohortsMaturing')}
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-2 text-right font-mono tabular-nums">{c.orders}</td>
                    <td className="px-2 py-2 text-right font-mono tabular-nums">{hasGroup ? c.activated : '—'}</td>
                    {showConnected && (
                      <td className="whitespace-nowrap px-2 py-2 text-right font-mono tabular-nums">
                        {c.connected}
                        {c.activated > 0 && (
                          <span className="ml-1 text-11 text-text-gray">{pct(c.connected, c.activated)}%</span>
                        )}
                      </td>
                    )}
                    <td className="px-2 py-2">
                      {hasGroup && rate != null ? (
                        <div className={cn('flex items-center gap-2', c.maturing && 'opacity-50')}>
                          <div className="h-2 w-24 overflow-hidden rounded-full bg-beige-2/60">
                            <div
                              className="h-full rounded-full bg-dark-purple"
                              style={{ width: `${Math.round(rate * 100)}%` }}
                            />
                          </div>
                          <span className="font-mono font-semibold tabular-nums text-dark-blue">
                            {Math.round(rate * 100)}%
                          </span>
                        </div>
                      ) : (
                        <span className="text-text-gray">{hasGroup ? '—' : t('orders.funnelPickGroup')}</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
