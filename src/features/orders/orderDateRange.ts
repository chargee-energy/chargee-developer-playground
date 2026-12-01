import {
  endOfDay,
  endOfMonth,
  endOfWeek,
  startOfDay,
  startOfMonth,
  startOfWeek,
  subDays,
  subMonths,
  subWeeks,
} from 'date-fns'

export type OrderDateRangePreset = 'all' | 'thisWeek' | 'lastWeek' | 'thisMonth' | 'lastMonth' | 'last30' | 'custom'

export interface OrderDateRange {
  preset: OrderDateRangePreset
  /** Custom range bounds as local "YYYY-MM-DD" days (inclusive). */
  from: string
  to: string
}

export const DATE_RANGE_PRESETS: OrderDateRangePreset[] = ['all', 'thisWeek', 'lastWeek', 'thisMonth', 'lastMonth', 'last30', 'custom']

const parseDay = (day: string) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, (m ?? 1) - 1, d ?? 1)
}

/**
 * Local-time [start, end] bounds (ms) for an order created-date range, or null for "all time".
 * Weeks start on Monday. An empty custom bound is left open.
 */
export function dateRangeBounds(range: OrderDateRange, now = new Date()): { start: number; end: number } | null {
  const week = { weekStartsOn: 1 as const }
  switch (range.preset) {
    case 'all':
      return null
    case 'thisWeek':
      return { start: startOfWeek(now, week).getTime(), end: endOfWeek(now, week).getTime() }
    case 'lastWeek': {
      const d = subWeeks(now, 1)
      return { start: startOfWeek(d, week).getTime(), end: endOfWeek(d, week).getTime() }
    }
    case 'thisMonth':
      return { start: startOfMonth(now).getTime(), end: endOfMonth(now).getTime() }
    case 'lastMonth': {
      const d = subMonths(now, 1)
      return { start: startOfMonth(d).getTime(), end: endOfMonth(d).getTime() }
    }
    case 'last30':
      return { start: startOfDay(subDays(now, 29)).getTime(), end: endOfDay(now).getTime() }
    case 'custom':
      return {
        start: range.from ? startOfDay(parseDay(range.from)).getTime() : -Infinity,
        end: range.to ? endOfDay(parseDay(range.to)).getTime() : Infinity,
      }
  }
}

/** Orders whose `createdAt` falls within the range (all orders for "all time"). */
export function filterByCreatedAt<T extends { createdAt: string }>(items: T[], range: OrderDateRange): T[] {
  const bounds = dateRangeBounds(range)
  if (!bounds) return items
  return items.filter((o) => {
    const created = new Date(o.createdAt).getTime()
    return created >= bounds.start && created <= bounds.end
  })
}
