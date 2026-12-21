import { endOfISOWeek, getISOWeek, getISOWeekYear, startOfISOWeek } from 'date-fns'
import { orderSerials, type Order } from '@/api/orderClient'

const norm = (s: string) => s.trim().toUpperCase()

export interface OrderCohort {
  /** Stable key, e.g. "2026-W51". */
  key: string
  isoYear: number
  isoWeek: number
  /** Monday 00:00 and Sunday 23:59:59.999 (local time) of the cohort week. */
  start: Date
  end: Date
  orders: number
  fulfilled: number
  /** Sparkies (serials) shipped in this cohort's fulfilled orders. */
  sparkies: number
  /** Of those, how many are activated in the selected Ampere group. */
  activated: number
  /** activated / sparkies (0–1), or null when nothing shipped yet. */
  activationRate: number | null
  /** Change in activation rate vs the previous comparable cohort (percentage points), or null. */
  deltaPp: number | null
  /**
   * The cohort is too recent to judge: customers are still receiving and
   * installing their Sparky, so its rate naturally reads low. Maturing cohorts
   * are shown but left out of the trend.
   */
  maturing: boolean
}

export interface CohortTrend {
  /** Least-squares slope of activation rate over the mature cohorts (percentage points per week). */
  slopePpPerWeek: number
  /** How many mature cohorts the slope was fitted over. */
  cohorts: number
}

/**
 * Buckets orders into ISO-week cohorts (Monday start) by `createdAt` and
 * computes order → fulfilled → activated figures for each, newest first.
 * Weeks without orders between the first and last cohort are included as
 * empty rows so gaps are visible.
 */
export function buildWeeklyCohorts(
  orders: Order[],
  activated: Set<string>,
  { maturingDays = 14, now = new Date() }: { maturingDays?: number; now?: Date } = {},
): OrderCohort[] {
  if (orders.length === 0) return []

  const byKey = new Map<string, OrderCohort>()
  const keyOf = (d: Date) => `${getISOWeekYear(d)}-W${String(getISOWeek(d)).padStart(2, '0')}`
  const ensure = (d: Date) => {
    const key = keyOf(d)
    let c = byKey.get(key)
    if (!c) {
      c = {
        key,
        isoYear: getISOWeekYear(d),
        isoWeek: getISOWeek(d),
        start: startOfISOWeek(d),
        end: endOfISOWeek(d),
        orders: 0,
        fulfilled: 0,
        sparkies: 0,
        activated: 0,
        activationRate: null,
        deltaPp: null,
        maturing: false,
      }
      byKey.set(key, c)
    }
    return c
  }

  let min = Infinity
  let max = -Infinity
  for (const order of orders) {
    const created = new Date(order.createdAt)
    const t = created.getTime()
    if (Number.isNaN(t)) continue
    min = Math.min(min, t)
    max = Math.max(max, t)
    const c = ensure(created)
    c.orders++
    if (order.status !== 'fulfilled') continue
    c.fulfilled++
    for (const { serial } of orderSerials(order)) {
      c.sparkies++
      if (activated.has(norm(serial))) c.activated++
    }
  }
  if (!Number.isFinite(min)) return []

  // Fill empty weeks between the first and last cohort.
  for (let d = startOfISOWeek(new Date(min)); d.getTime() <= max; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7)) {
    ensure(d)
  }

  const maturingFrom = now.getTime() - maturingDays * 24 * 60 * 60 * 1000
  const cohorts = [...byKey.values()].sort((a, b) => a.start.getTime() - b.start.getTime())

  // Oldest → newest: rate, maturity and delta vs the previous cohort that shipped something.
  let prevRate: number | null = null
  for (const c of cohorts) {
    c.activationRate = c.sparkies > 0 ? c.activated / c.sparkies : null
    c.maturing = c.end.getTime() > maturingFrom
    if (c.activationRate != null) {
      c.deltaPp = prevRate != null ? (c.activationRate - prevRate) * 100 : null
      prevRate = c.activationRate
    }
  }

  return cohorts.reverse()
}

/**
 * Direction of the activation rate across mature cohorts: the least-squares
 * slope in percentage points per week, weighting every week equally. Needs at
 * least three mature cohorts that shipped Sparkies; otherwise null.
 */
export function cohortTrend(cohorts: OrderCohort[], lastN = 8): CohortTrend | null {
  const mature = cohorts
    .filter((c) => !c.maturing && c.activationRate != null)
    .slice(0, lastN)
    .reverse()
  if (mature.length < 3) return null

  // x = weeks since the first point (so gaps count), y = rate in pp.
  const WEEK = 7 * 24 * 60 * 60 * 1000
  const x0 = mature[0].start.getTime()
  const xs = mature.map((c) => Math.round((c.start.getTime() - x0) / WEEK))
  const ys = mature.map((c) => (c.activationRate as number) * 100)
  const n = xs.length
  const mx = xs.reduce((a, b) => a + b, 0) / n
  const my = ys.reduce((a, b) => a + b, 0) / n
  let num = 0
  let den = 0
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my)
    den += (xs[i] - mx) ** 2
  }
  if (den === 0) return null
  return { slopePpPerWeek: num / den, cohorts: n }
}
