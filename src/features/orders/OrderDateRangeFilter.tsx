import { useTranslation } from 'react-i18next'
import { CalendarDaysIcon } from '@heroicons/react/24/outline'
import { DATE_RANGE_PRESETS, type OrderDateRange, type OrderDateRangePreset } from './orderDateRange'

interface Props {
  range: OrderDateRange
  onChange: (range: OrderDateRange) => void
}

/** Page-level filter on order created date: a preset, or a custom from/to range. */
export function OrderDateRangeFilter({ range, onChange }: Props) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-wrap items-center gap-2">
      <CalendarDaysIcon className="size-5 text-text-gray" />
      <span className="text-13 font-semibold text-text-gray">{t('orders.dateRangeLabel')}</span>
      <select
        className="input w-auto py-1.5 text-13"
        value={range.preset}
        onChange={(e) => onChange({ ...range, preset: e.target.value as OrderDateRangePreset })}
        aria-label={t('orders.dateRangeLabel')}
      >
        {DATE_RANGE_PRESETS.map((p) => (
          <option key={p} value={p}>
            {t(`orders.dateRange_${p}`)}
          </option>
        ))}
      </select>
      {range.preset === 'custom' && (
        <>
          <input
            type="date"
            className="input w-auto py-1.5 text-13"
            value={range.from}
            max={range.to || undefined}
            onChange={(e) => onChange({ ...range, from: e.target.value })}
            aria-label={t('orders.dateRangeFrom')}
          />
          <span className="text-13 text-text-gray">–</span>
          <input
            type="date"
            className="input w-auto py-1.5 text-13"
            value={range.to}
            min={range.from || undefined}
            onChange={(e) => onChange({ ...range, to: e.target.value })}
            aria-label={t('orders.dateRangeTo')}
          />
        </>
      )}
    </div>
  )
}
