/**
 * Where an asset's data comes from. One rule for every report and for the
 * Orders "Asset connected" check, so they never disagree:
 * - `local`: read through a local gateway (Sparky/Flint),
 * - `chargee`: Chargee's own cloud vendor integrations (Ampere `grid`),
 * - `enode`: the Enode cloud integration.
 */
export type ConnectionSource = 'local' | 'chargee' | 'enode'

export const CONNECTION_SOURCES: ConnectionSource[] = ['local', 'chargee', 'enode']

/** Integration path when the API exposes it: a local gateway or a cloud vendor integration. */
export type IntegrationPath = 'local' | 'cloud'

export interface ConnectionFlags {
  isSteerable?: unknown
  liveDataSupported?: unknown
}

/**
 * Steerable or live-capable. Enode devices are never either, so this also
 * decides the stale threshold (1 min live vs 8 h periodic) in the reports.
 */
export function isLiveConnection(flags: ConnectionFlags | null | undefined): boolean {
  return flags?.isSteerable === true || flags?.liveDataSupported === true
}

/**
 * Source of an asset from its flags and, when known, its integration path.
 * - A local integration is `local`.
 * - A cloud integration is `chargee` when steerable or live-capable (Enode
 *   never is), otherwise `enode`.
 * - Without an integration path (the per-device endpoints don't expose one
 *   yet), live-capable assets count as `local` and the rest as `enode`.
 *   Chargee cloud can't be told apart there until the API says so.
 */
export function deriveConnectionSource(
  flags: ConnectionFlags | null | undefined,
  integration?: IntegrationPath | null,
): ConnectionSource {
  if (integration === 'local') return 'local'
  const live = isLiveConnection(flags)
  if (integration === 'cloud') return live ? 'chargee' : 'enode'
  return live ? 'local' : 'enode'
}

/** Count of rows per source, e.g. for the reports' Local / Chargee cloud / Enode tiles. */
export function sourceSplit(rows: { connectionType: ConnectionSource }[]): Record<ConnectionSource, number> {
  const out: Record<ConnectionSource, number> = { local: 0, chargee: 0, enode: 0 }
  for (const r of rows) if (r.connectionType in out) out[r.connectionType]++
  return out
}
