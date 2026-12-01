export type SortDir = 'asc' | 'desc'

/** How a field's values compare: as text (default), numerically, or as timestamps. */
export type SortType = 'text' | 'number' | 'time'

/** A "Sort by" option: a row field and the `reports.col.*` key that labels it. */
export interface SortOption<K extends string = string> {
  key: K
  labelKey: string
  type?: SortType
}

/** Scalar used for sorting. Missing values sort first ascending (last descending). */
export function sortValue(v: unknown, type: SortType = 'text'): string | number {
  if (type === 'text') return v == null ? '' : String(v).toLowerCase()
  if (v == null || v === '') return -Infinity
  if (type === 'time') {
    const t = new Date(v as string).getTime()
    return Number.isNaN(t) ? -Infinity : t
  }
  return Number(v) // booleans sort as 0/1
}

export function sortRows<T>(rows: T[], value: (row: T) => string | number, dir: SortDir): T[] {
  const d = dir === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    const av = value(a)
    const bv = value(b)
    if (av < bv) return -d
    if (av > bv) return d
    return 0
  })
}
