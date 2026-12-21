import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDownIcon } from '@heroicons/react/24/outline'
import { ExportCsvButton } from '@/components/common/ExportCsvButton'
import { format } from 'date-fns'
import { cn } from '@/utils/cn'
import { type ActivationCurve, type OrderCohort } from './orderCohorts'
import { ActivationCurvesChart } from './ActivationCurvesChart'

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0)
const ratePct = (r: number | null) => (r == null ? '—' : `${Math.round(r * 100)}%`)

interface Props {
  cohorts: OrderCohort[]
  /** Whether activation data is available (a group, or Sparky lookups). */
  hasGroup: boolean
  /** Shown instead of activation figures when they aren't available. */
  pickHint?: string
  loading?: boolean
  maturingDays: number
  /** Activation curves per order month, shown when the card is open. */
  curves: ActivationCurve[]
  /** Show the Asset connected column (only once a connected-asset check covers the current scope). */
  showConnected?: boolean
}

/**
 * Weekly order cohorts (by created week) with activation, newest first.
 * Collapsed by default to one slim row; opened, it shows activation curves
 * per order month and the weekly table.
 */
export function OrderCohortTable({ cohorts, hasGroup, pickHint, loading, maturingDays, curves, showConnected }: Props) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)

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
        [`activatedWithin${maturingDays}dPct`]: hasGroup && c.windowRate != null ? (c.windowRate * 100).toFixed(1) : '',
        maturing: c.maturing ? 'yes' : 'no',
      })),
    [cohorts, hasGroup, showConnected, maturingDays],
  )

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
        <div className="mt-2">
          <p className="max-w-3xl text-12 text-text-gray">
            {t('orders.cohortsSubtitle', { days: maturingDays })} {t('orders.cohortsTimingNote')}
          </p>
        </div>
      )}

      {open && hasGroup && !loading && (
        <section className="mt-4">
          <h3 className="text-13 font-bold text-dark-blue">{t('orders.cohortsCurvesTitle')}</h3>
          <p className="mb-2 text-12 text-text-gray">{t('orders.cohortsCurvesHint')}</p>
          <ActivationCurvesChart curves={curves} windowDays={maturingDays} />
        </section>
      )}

      {!open ? null : loading ? (
        <p className="mt-3 py-6 text-center text-13 text-text-gray">{t('common.loading')}</p>
      ) : cohorts.length === 0 ? (
        <p className="mt-3 py-6 text-center text-13 text-text-gray">{t('orders.empty')}</p>
      ) : (
        <>
          <div className="mt-4 flex justify-end">
            <ExportCsvButton rows={csvRows} filename="order-cohorts-weekly.csv" />
          </div>
          <div className="mt-2 max-h-[28rem] overflow-auto">
            <table className="w-full text-13">
              <thead className="sticky top-0 bg-white">
                <tr className="text-left text-11 uppercase tracking-wide text-text-gray">
                  <th className="py-2 pr-3 font-bold">{t('orders.cohortsWeek')}</th>
                  <th className="px-2 py-2 text-right font-bold">{t('orders.statTotal')}</th>
                  <th className="px-2 py-2 text-right font-bold">{t('orders.statActivated')}</th>
                  {showConnected && (
                    <th className="px-2 py-2 text-right font-bold">{t('orders.statAssetConnected')}</th>
                  )}
                  <th className="px-2 py-2 font-bold">{t('orders.cohortsActivationRate')}</th>
                  <th
                    className="px-2 py-2 text-right font-bold"
                    title={t('orders.cohortsWithinHint', { days: maturingDays })}
                  >
                    {t('orders.cohortsWithin', { days: maturingDays })}
                  </th>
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
                          <span className="text-text-gray">{hasGroup ? '—' : (pickHint ?? t('orders.funnelPickGroup'))}</span>
                        )}
                      </td>
                      <td className="px-2 py-2 text-right font-mono tabular-nums">
                        {hasGroup ? ratePct(c.windowRate) : '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
