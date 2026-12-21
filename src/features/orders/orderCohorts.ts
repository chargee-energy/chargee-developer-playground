import { endOfISOWeek, getISOWeek, getISOWeekYear, startOfISOWeek } from 'date-fns'
import { orderSerials, type Order } from '@/api/orderClient'

const norm = (s: string) => s.trim().toUpperCase()
const DAY = 24 * 60 * 60 * 1000
/** Weeks pooled into the rolling rate. */
export const ROLLING_WEEKS = 4

/**
 * When an order's Sparkies shipped: its fulfilled date, or its created date
 * when the Order API has none.
 */
export function shippedAt(order: Order): number {
  const t = new Date(order.fulfilledAt ?? order.createdAt).getTime()
  return Number.isNaN(t) ? new Date(order.createdAt).getTime() : t
}

/** Whole days from shipping to activation, clamped at 0 (a Sparky linked before it shipped counts as day 0). */
const daysToActivate = (shipped: number, activated: number) => Math.max(0, (activated - shipped) / DAY)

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
  /** Of the activated, how many have a connected asset (0 unless a `connected` set is given). */
  connected: number
  /** activated / sparkies (0–1), or null when nothing shipped yet. */
  activationRate: number | null
  /** Sparkies activated within `windowDays` of shipping. */
  withinWindow: number
  /** Every Sparky in the cohort shipped at least `windowDays` ago, so `windowRate` is final. */
  windowMature: boolean
  /** withinWindow / sparkies (0–1); null until the cohort is window-mature or when nothing shipped. */
  windowRate: number | null
  /**
   * Pooled window rate over the 4 calendar weeks ending with this one (only
   * window-mature weeks count): smooths week-to-week noise. Null when this
   * week isn't window-mature or nothing shipped in the 4 weeks.
   */
  rollingRate: number | null
  /**
   * The cohort is too recent to judge: customers are still receiving and
   * installing their Sparky, so its rate naturally reads low. Maturing cohorts
   * are shown but left out of the trend.
   */
  maturing: boolean
}

/**
 * Buckets orders into ISO-week cohorts (Monday start) by `createdAt` and
 * computes order → fulfilled → activated figures for each, newest first.
 * With `activatedAt` (activation time per normalized serial) it also counts
 * the Sparkies activated within `windowDays` of shipping, and a pooled
 * rolling rate over the last 4 weeks.
 * Weeks without orders between the first and last cohort are included as
 * empty rows so gaps are visible.
 */
export function buildWeeklyCohorts(
  orders: Order[],
  activated: Set<string>,
  {
    maturingDays = 14,
    windowDays = 14,
    now = new Date(),
    connected,
    activatedAt,
  }: {
    maturingDays?: number
    /** Days after shipping within which an activation counts for `windowRate`. */
    windowDays?: number
    now?: Date
    /** Normalized serials whose address has a connected asset. */
    connected?: Set<string>
    /** Activation time (ms) per normalized serial. */
    activatedAt?: Map<string, number>
  } = {},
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
        connected: 0,
        activationRate: null,
        withinWindow: 0,
        windowMature: true,
        windowRate: null,
        rollingRate: null,
        maturing: false,
      }
      byKey.set(key, c)
    }
    return c
  }

  const windowCutoff = now.getTime() - windowDays * DAY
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
    const shipped = shippedAt(order)
    for (const { serial } of orderSerials(order)) {
      c.sparkies++
      if (shipped > windowCutoff) c.windowMature = false
      const key = norm(serial)
      if (!activated.has(key)) continue
      c.activated++
      if (connected?.has(key)) c.connected++
      const at = activatedAt?.get(key)
      if (at != null && daysToActivate(shipped, at) <= windowDays) c.withinWindow++
    }
  }
  if (!Number.isFinite(min)) return []

  // Fill empty weeks between the first and last cohort.
  for (
    let d = startOfISOWeek(new Date(min));
    d.getTime() <= max;
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7)
  ) {
    ensure(d)
  }

  const maturingFrom = now.getTime() - maturingDays * 24 * 60 * 60 * 1000
  const cohorts = [...byKey.values()].sort((a, b) => a.start.getTime() - b.start.getTime())

  for (const c of cohorts) {
    c.activationRate = c.sparkies > 0 ? c.activated / c.sparkies : null
    c.maturing = c.end.getTime() > maturingFrom
    c.windowRate = c.windowMature && c.sparkies > 0 ? c.withinWindow / c.sparkies : null
  }
  // Oldest first here, so the window is this week and the 3 before it (weeks are contiguous).
  cohorts.forEach((c, i) => {
    if (!c.windowMature) return
    let within = 0
    let shipped = 0
    for (const w of cohorts.slice(Math.max(0, i - ROLLING_WEEKS + 1), i + 1)) {
      if (!w.windowMature) continue
      within += w.withinWindow
      shipped += w.sparkies
    }
    c.rollingRate = shipped > 0 ? within / shipped : null
  })

  return cohorts.reverse()
}

export interface RollingTrend {
  /** Rolling rate (0–1) per window-mature week, oldest first, for the sparkline. */
  points: { key: string; isoWeek: number; start: Date; rate: number }[]
  /** Latest rolling rate (0–1). */
  current: number
  /** Rolling rate 4 weeks earlier (0–1), when there is one. */
  previous: number | null
}

/**
 * The rolling within-window rate over the last `lastN` window-mature weeks,
 * with the latest value and the one 4 weeks before it (a non-overlapping
 * window). Null when no week has a rolling rate yet.
 */
export function rollingTrend(cohorts: OrderCohort[], lastN = 16): RollingTrend | null {
  const withRate = cohorts.filter((c) => c.rollingRate != null) // newest first
  if (withRate.length === 0) return null
  const latest = withRate[0]
  const prevWeek = cohorts.find((c) => c.start.getTime() === latest.start.getTime() - ROLLING_WEEKS * 7 * DAY)
  return {
    points: withRate
      .slice(0, lastN)
      .reverse()
      .map((c) => ({ key: c.key, isoWeek: c.isoWeek, start: c.start, rate: c.rollingRate as number })),
    current: latest.rollingRate as number,
    previous: prevWeek?.rollingRate ?? null,
  }
}

export interface ActivationCurve {
  /** "2026-09" */
  key: string
  /** First day of the month. */
  month: Date
  sparkies: number
  /** Share activated (0–1) by day d since shipping; null once too few Sparkies have been out d days. */
  byDay: (number | null)[]
}

/**
 * Activation curves for the most recent order months: for each day d since
 * shipping, the share of that month's shipped Sparkies activated by day d.
 * Only Sparkies shipped at least d days ago count at day d, and a curve stops
 * once fewer than half of its Sparkies (or fewer than 5) have been out that
 * long, so young months don't read as low.
 */
export function buildActivationCurves(
  orders: Order[],
  activated: Set<string>,
  activatedAt: Map<string, number>,
  {
    months = 4,
    maxDays = 60,
    minSparkies = 5,
    now = new Date(),
  }: { months?: number; maxDays?: number; minSparkies?: number; now?: Date } = {},
): ActivationCurve[] {
  const byMonth = new Map<string, { month: Date; ships: { shipped: number; days: number | null }[] }>()
  for (const order of orders) {
    if (order.status !== 'fulfilled') continue
    const created = new Date(order.createdAt)
    if (Number.isNaN(created.getTime())) continue
    const key = `${created.getFullYear()}-${String(created.getMonth() + 1).padStart(2, '0')}`
    let m = byMonth.get(key)
    if (!m) byMonth.set(key, (m = { month: new Date(created.getFullYear(), created.getMonth(), 1), ships: [] }))
    const shipped = shippedAt(order)
    for (const { serial } of orderSerials(order)) {
      const k = norm(serial)
      const at = activated.has(k) ? activatedAt.get(k) : undefined
      m.ships.push({ shipped, days: at != null ? daysToActivate(shipped, at) : null })
    }
  }

  const nowMs = now.getTime()
  const curves: ActivationCurve[] = []
  for (const [key, { month, ships }] of byMonth) {
    if (ships.length < minSparkies) continue
    const floor = Math.max(minSparkies, Math.ceil(ships.length / 2))
    const byDay: (number | null)[] = []
    for (let d = 0; d <= maxDays; d++) {
      const observable = ships.filter((s) => nowMs - s.shipped >= d * DAY)
      if (observable.length < floor) {
        byDay.push(null)
        continue
      }
      byDay.push(observable.filter((s) => s.days != null && s.days <= d).length / observable.length)
    }
    // Needs at least a week of curve to say anything.
    if (byDay.filter((v) => v != null).length < 8) continue
    curves.push({ key, month, sparkies: ships.length, byDay })
  }
  return curves.sort((a, b) => a.month.getTime() - b.month.getTime()).slice(-months)
}
