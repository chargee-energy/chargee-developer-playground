import { useMemo, useState } from 'react'
import { sortRows, sortValue, type SortDir, type SortOption } from './reportSort'

/** A chip group that filters rows on one categorical value. */
export interface ReportFilterGroup<T> {
  id: string
  /** `reports.col.*` key labelling the group. */
  labelKey: string
  value: (row: T) => string | null
  /** Chip values in display order. Omitted: the distinct values present in the rows. */
  values?: string[]
  /** i18n prefix for chip labels (`${labelPrefix}.${value}`). Omitted: the raw value. */
  labelPrefix?: string
}

/** Search, filter chips and sort options for one report. Define it at module level. */
export interface ReportFilterConfig<T, K extends keyof T & string> {
  /** Fields folded into the free-text search. */
  search: (row: T) => Array<string | null | undefined>
  groups: ReportFilterGroup<T>[]
  sortOptions: SortOption<K>[]
  defaultSort: { key: K; dir: SortDir }
}

/**
 * Local search/filter/sort state for a report table. Produces `view` (filtered
 * + sorted rows), which the table, the CSV export and the recounting tiles use.
 */
export function useReportFilters<T, K extends keyof T & string>(rows: T[], config: ReportFilterConfig<T, K>) {
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<Record<string, Set<string>>>({})
  const [sortKey, setSortKey] = useState<K>(config.defaultSort.key)
  const [sortDir, setSortDir] = useState<SortDir>(config.defaultSort.dir)

  const active = search.trim() !== '' || Object.values(selected).some((s) => s.size > 0)

  const toggle = (groupId: string, value: string) =>
    setSelected((prev) => {
      const next = new Set(prev[groupId])
      if (next.has(value)) next.delete(value)
      else next.add(value)
      return { ...prev, [groupId]: next }
    })

  const clear = () => {
    setSearch('')
    setSelected({})
  }

  const groups = useMemo(
    () =>
      config.groups.map((g) => ({
        ...g,
        values: g.values ?? [...new Set(rows.map(g.value).filter((v): v is string => !!v))].sort(),
      })),
    [config, rows],
  )

  const view = useMemo(() => {
    const needle = search.trim().toLowerCase()
    const filtered = rows.filter((r) => {
      for (const g of config.groups) {
        const sel = selected[g.id]
        if (sel?.size && !sel.has(g.value(r) ?? '')) return false
      }
      if (needle && !config.search(r).filter(Boolean).join(' ').toLowerCase().includes(needle)) return false
      return true
    })
    const type = config.sortOptions.find((o) => o.key === sortKey)?.type
    return sortRows(filtered, (r) => sortValue(r[sortKey], type), sortDir)
  }, [rows, config, search, selected, sortKey, sortDir])

  return {
    view,
    active,
    groups,
    search,
    setSearch,
    selected,
    toggle,
    clear,
    sort: {
      options: config.sortOptions,
      sortKey,
      sortDir,
      setSortKey: (key: K) => setSortKey(key),
      setSortDir: (dir: SortDir) => setSortDir(dir),
    },
  }
}

export type ReportFilters<T, K extends keyof T & string> = ReturnType<typeof useReportFilters<T, K>>
