import { deriveFreshness } from './reportFreshness'
import { isLiveConnection, type ConnectionFlags } from './reportConnection'

/** Steerable or live-capable inverters stream live, so their data is stale after 1 minute. */
export const LOCAL_STALE_MS = 60 * 1000
/** Other inverters report periodically, so stale after 8 hours. */
export const CLOUD_STALE_MS = 8 * 60 * 60 * 1000
/**
 * A Sparky feeds P1 electricity readings roughly every few seconds to minutes;
 * if the latest reading is older than 15 minutes we treat the Sparky as inactive
 * (and therefore unusable for local inverter curtailment).
 */
export const SPARKY_STALE_MS = 15 * 60 * 1000

export type ProductionStatus = 'connected' | 'stale' | 'disconnected'
/** Whether the address's Sparky is delivering fresh electricity data. */
export type SparkyStatus = 'active' | 'inactive' | 'none'

/**
 * Production health from the last production state:
 * - `disconnected` when there is no state/timestamp,
 * - `stale` when the timestamp is older than the threshold: 1 min when the
 *   inverter is steerable or live-capable (it streams), otherwise 8 h,
 * - `connected` otherwise.
 * The threshold follows the device's flags, not its source (see
 * `reportConnection`), so the same inverter is fresh or stale everywhere.
 */
export function deriveProductionStatus(
  lastProductionState: { time?: string | null } | null | undefined,
  connection?: ConnectionFlags,
): ProductionStatus {
  const time = lastProductionState?.time
  if (!lastProductionState || !time) return 'disconnected'

  const threshold = isLiveConnection(connection) ? LOCAL_STALE_MS : CLOUD_STALE_MS
  const ageMs = Date.now() - new Date(time).getTime()
  if (Number.isFinite(ageMs) && ageMs > threshold) return 'stale'
  return 'connected'
}

/**
 * Whether the address's Sparky is delivering fresh electricity data:
 * - `none` when the address has no Sparky at all,
 * - `active` when its smart meter last reported within `SPARKY_STALE_MS`,
 * - `inactive` otherwise (stale or no reading — so it can't curtail local inverters).
 */
export function deriveSparkyStatus(hasSparky: boolean, lastElectricityTime: string | null): SparkyStatus {
  if (!hasSparky) return 'none'
  return deriveFreshness(lastElectricityTime, SPARKY_STALE_MS) === 'connected' ? 'active' : 'inactive'
}
