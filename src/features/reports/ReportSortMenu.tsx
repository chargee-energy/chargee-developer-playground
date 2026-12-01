import { useTranslation } from 'react-i18next'
import { ArrowLongDownIcon, ArrowLongUpIcon } from '@heroicons/react/24/outline'
import type { SortDir, SortOption } from './reportSort'

interface Props<K extends string> {
  options: SortOption<K>[]
  sortKey: K
  sortDir: SortDir
  setSortKey: (key: K) => void
  setSortDir: (dir: SortDir) => void
}

/** "Sort by" field picker plus an ascending/descending toggle. */
export function ReportSortMenu<K extends string>({ options, sortKey, sortDir, setSortKey, setSortDir }: Props<K>) {
  const { t } = useTranslation()
  return (
    <div>
      <label className="label">{t('reports.filters.sortBy')}</label>
      <div className="flex items-center gap-2">
        <select
          className="input w-auto min-w-[11rem] pr-9"
          value={sortKey}
          onChange={(e) => setSortKey(e.target.value as K)}
        >
          {options.map((o) => (
            <option key={o.key} value={o.key}>
              {t(`reports.col.${o.labelKey}`)}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn-secondary"
          title={t(`reports.filters.dir.${sortDir}`)}
          onClick={() => setSortDir(sortDir === 'asc' ? 'desc' : 'asc')}
        >
          {sortDir === 'asc' ? <ArrowLongUpIcon className="size-4" /> : <ArrowLongDownIcon className="size-4" />}
        </button>
      </div>
    </div>
  )
}
