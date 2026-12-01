import { useTranslation } from 'react-i18next'
import { MagnifyingGlassIcon, XMarkIcon } from '@heroicons/react/24/outline'
import { cn } from '@/utils/cn'
import { ReportSortMenu } from './ReportSortMenu'
import type { ReportFilters } from './reportFilters'

function Chip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'rounded-full px-3 py-1 text-13 font-semibold transition-colors',
        active ? 'bg-dark-purple text-white' : 'bg-white text-text-gray hover:bg-beige/60',
      )}
    >
      {label}
    </button>
  )
}

/** Search, sort and filter-chip toolbar shared by the group-wide device reports. */
export function ReportFilterBar<T, K extends keyof T & string>({ filters }: { filters: ReportFilters<T, K> }) {
  const { t } = useTranslation()
  const { search, setSearch, selected, toggle, clear, active, groups, sort } = filters
  const chipGroups = groups.filter((g) => g.values.length > 0)

  return (
    <div className="flex flex-col gap-4 border-b border-beige-2 pb-4">
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-[16rem] flex-1">
          <label className="label">{t('reports.filters.search')}</label>
          <div className="relative">
            <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-gray" />
            <input
              className="input pl-9"
              placeholder={t('reports.filters.searchPlaceholder')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <ReportSortMenu<K> {...sort} />

        {active && (
          <button type="button" className="btn-secondary ml-auto" onClick={clear}>
            <XMarkIcon className="size-4" />
            {t('reports.filters.clear')}
          </button>
        )}
      </div>

      {chipGroups.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          {chipGroups.map((g) => (
            <div key={g.id} className="flex flex-wrap items-center gap-2">
              <span className="text-11 font-bold uppercase tracking-wide text-text-gray">
                {t(`reports.col.${g.labelKey}`)}
              </span>
              {g.values.map((v) => (
                <Chip
                  key={v}
                  label={g.labelPrefix ? t(`${g.labelPrefix}.${v}`) : v}
                  active={!!selected[g.id]?.has(v)}
                  onClick={() => toggle(g.id, v)}
                />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
