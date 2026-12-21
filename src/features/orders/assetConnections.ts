import { chargerControllerGetChargersForAddressV2 } from '@/api/generated/chargers/chargers'
import { solarInvertersControllerListV2 } from '@/api/generated/solar-inverters/solar-inverters'
import { vehicleControllerGetVehiclesForAddressV2 } from '@/api/generated/vehicles/vehicles'
import { batteryControllerGetBatteriesForAddressV2 } from '@/api/generated/batteries/batteries'
import { hvacControllerGetHvacsForAddressV2 } from '@/api/generated/hvacs/hvacs'
import type { GroupAddressDto } from '@/api/generated/model'
import { mapWithConcurrency } from '@/utils/concurrency'
import { deriveProductionStatus } from '@/features/reports/reportSolarStatus'
import { CONNECTION_SOURCES, deriveConnectionSource, type ConnectionSource } from '@/features/reports/reportConnection'
import { loadGroupInverters } from '@/features/reports/groupInverters'
import { buildRows as buildChargerRows } from '@/features/reports/useAllChargersReport'
import { buildRows as buildVehicleRows } from '@/features/reports/useAllVehiclesReport'
import { buildRows as buildBatteryRows } from '@/features/reports/useAllBatteriesReport'
import { buildRows as buildHvacRows } from '@/features/reports/useAllHvacsReport'

/** Same three sources as the device reports (see `reportConnection`). */
export type AssetSource = ConnectionSource
export type AssetCategory = 'inverter' | 'charger' | 'vehicle' | 'battery' | 'hvac'
/** Which asset categories to check: just inverters (one group call) or every category (per-address calls). */
export type AssetScope = 'inverters' | 'all'

export const ASSET_SOURCES: AssetSource[] = CONNECTION_SOURCES

export interface ConnectedAsset {
  addressUuid: string
  category: AssetCategory
  source: AssetSource
  /** Sent data within its category's stale threshold (same thresholds as the device reports). */
  fresh: boolean
}

export interface AssetCheckResult {
  scope: AssetScope
  assets: ConnectedAsset[]
  /** Addresses checked per-address (0 for an inverters-only check). */
  addressesChecked: number
  /** Per-address requests that failed (those addresses' other assets still count). */
  failedRequests: number
  checkedAt: string
}

/** Every inverter in the group with its source and freshness, from one paged group call. */
async function loadInverterAssets(groupUuid: string, signal: AbortSignal): Promise<ConnectedAsset[]> {
  return (await loadGroupInverters(groupUuid, signal)).map((inv) => {
    const flags = { isSteerable: inv.isSteerable, liveDataSupported: inv.isLiveDataSupported }
    return {
      addressUuid: inv.addressUuid,
      category: 'inverter' as const,
      // Same rules as the All Solar Inverters report: source from the shared
      // helper, freshness from lastProductionState.time (`lastDataAt`).
      source: deriveConnectionSource(flags, inv.connectionType),
      fresh: deriveProductionStatus(inv.lastDataAt ? { time: inv.lastDataAt } : null, flags) === 'connected',
    }
  })
}

const ADDRESS_CONCURRENCY = 4
const STAGGER_MS = 60

type Task = { address: GroupAddressDto; category: AssetCategory }

/**
 * Per-address device calls, one request per address per category: always for
 * chargers, EVs, batteries and HVAC (no group endpoint exists for those yet),
 * and for inverters too when there is no group. Rows, sources and freshness
 * come from the same rules as the device reports.
 */
async function loadPerAddressAssets(
  addresses: GroupAddressDto[],
  categories: AssetCategory[],
  signal: AbortSignal,
  onProgress?: (done: number, total: number) => void,
): Promise<{ assets: ConnectedAsset[]; failed: number }> {
  const tasks: Task[] = addresses.flatMap((address) => categories.map((category) => ({ address, category })))
  let failed = 0
  const perTask = await mapWithConcurrency(
    tasks,
    ADDRESS_CONCURRENCY,
    async ({ address, category }): Promise<ConnectedAsset[]> => {
      try {
        const base = { addressUuid: address.uuid, category }
        switch (category) {
          case 'inverter': {
            // Per-address inverters don't say local vs cloud integration, so
            // Chargee cloud can't be told apart here (it reads as local).
            const res = await solarInvertersControllerListV2(address.uuid, undefined, signal)
            return (res.results ?? []).map((inv) => ({
              ...base,
              source: deriveConnectionSource(inv.info),
              fresh: deriveProductionStatus(inv.lastProductionState, inv.info) === 'connected',
            }))
          }
          case 'charger': {
            const res = await chargerControllerGetChargersForAddressV2(address.uuid, undefined, signal)
            return buildChargerRows(address, res.results ?? []).map((r) => ({
              ...base,
              source: r.connectionType,
              fresh: r.status === 'connected',
            }))
          }
          case 'vehicle': {
            const res = await vehicleControllerGetVehiclesForAddressV2(address.uuid, undefined, signal)
            return buildVehicleRows(address, res.results ?? []).map((r) => ({
              ...base,
              source: r.connectionType,
              fresh: r.status === 'connected',
            }))
          }
          case 'battery': {
            const res = await batteryControllerGetBatteriesForAddressV2(address.uuid, undefined, signal)
            return buildBatteryRows(address, res.results ?? []).map((r) => ({
              ...base,
              source: r.connectionType,
              fresh: r.status === 'connected',
            }))
          }
          case 'hvac': {
            const res = await hvacControllerGetHvacsForAddressV2(address.uuid, undefined, signal)
            return buildHvacRows(address, res.results ?? []).map((r) => ({
              ...base,
              source: r.connectionType,
              fresh: r.status === 'connected',
            }))
          }
        }
      } catch (err) {
        if (signal.aborted) throw err
        failed++
        return []
      }
    },
    { signal, minDelayMs: STAGGER_MS, onProgress },
  )
  return { assets: perTask.flat(), failed }
}

const OTHER_CATEGORIES: AssetCategory[] = ['charger', 'vehicle', 'battery', 'hvac']

/** Requests a check costs: per-address calls, plus the one group call for inverters when there is a group. */
export function assetCheckRequests(hasGroup: boolean, addressCount: number, scope: AssetScope): number {
  const perAddress = (hasGroup ? 0 : 1) + (scope === 'all' ? OTHER_CATEGORIES.length : 0)
  return addressCount * perAddress
}

/**
 * Loads connected assets for the activated addresses. With a group, inverters
 * come from the single group call; without one (Sparky lookup mode) they are
 * one request per address. The `all` scope adds the other categories per
 * address. Only `addresses` (the activated ones) are checked.
 */
export async function checkConnectedAssets(
  groupUuid: string | null,
  addresses: GroupAddressDto[],
  scope: AssetScope,
  signal: AbortSignal,
  onProgress?: (done: number, total: number) => void,
): Promise<AssetCheckResult> {
  const wanted = new Set(addresses.map((a) => a.uuid))
  const inverters = groupUuid
    ? (await loadInverterAssets(groupUuid, signal)).filter((a) => wanted.has(a.addressUuid))
    : []
  const categories = [
    ...(groupUuid ? [] : (['inverter'] as AssetCategory[])),
    ...(scope === 'all' ? OTHER_CATEGORIES : []),
  ]
  const perAddress = categories.length
    ? await loadPerAddressAssets(addresses, categories, signal, onProgress)
    : { assets: [], failed: 0 }
  return {
    scope,
    assets: [...inverters, ...perAddress.assets],
    addressesChecked: categories.length ? addresses.length : 0,
    failedRequests: perAddress.failed,
    checkedAt: new Date().toISOString(),
  }
}

/**
 * Addresses with at least one fresh asset matching the selected sources and
 * category scope (an `all` result can still be narrowed to inverters).
 */
export function connectedAddressUuids(
  assets: ConnectedAsset[],
  sources: Set<AssetSource>,
  scope: AssetScope,
): Set<string> {
  const out = new Set<string>()
  for (const a of assets) {
    if (!a.fresh || !sources.has(a.source)) continue
    if (scope === 'inverters' && a.category !== 'inverter') continue
    out.add(a.addressUuid)
  }
  return out
}
