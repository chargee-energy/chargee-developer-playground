import { useCallback } from 'react'
import { solarInvertersControllerListV2 } from '@/api/generated/solar-inverters/solar-inverters'
import type { GroupAddressDto, SolarInverterDto } from '@/api/generated/model'
import { useAddressReport } from './useAddressReport'
import {
  deriveConnectionType,
  deriveProductionStatus,
  deriveSparkyStatus,
  type ConnectionType,
  type ProductionStatus,
  type SparkyStatus,
} from './reportSolarStatus'

export interface SolarInverterReportRow {
  addressUuid: string
  sparkySerial: string | null
  flintSerial: string | null
  identifier: string
  brand: string
  model: string | null
  connectionType: ConnectionType
  productionStatus: ProductionStatus
  lastProductionTime: string | null
  isProducing: boolean | null
  productionRateWh: number | null
  sparkyStatus: SparkyStatus
  lastElectricityTime: string | null
  createdAt: string | null
}

function buildRows(
  address: GroupAddressDto,
  inverters: SolarInverterDto[],
  sparky: { status: SparkyStatus; lastElectricityTime: string | null },
): SolarInverterReportRow[] {
  return inverters.map((inv) => {
    const info: any = inv.info ?? {}
    const ps: any = inv.lastProductionState ?? null
    return {
      addressUuid: address.uuid,
      sparkySerial: address.sparky?.serialNumber ?? null,
      flintSerial: address.flint?.serialNumber ?? null,
      identifier: inv.identifier,
      brand: info.brand ?? '',
      model: info.model ?? null,
      connectionType: deriveConnectionType(info),
      productionStatus: deriveProductionStatus(ps, info),
      lastProductionTime: ps?.time ?? null,
      isProducing: ps ? ps.isProducing ?? null : null,
      productionRateWh: ps ? ps.productionRate ?? null : null,
      sparkyStatus: sparky.status,
      lastElectricityTime: sparky.lastElectricityTime,
      createdAt: inv.createdAt ?? null,
    }
  })
}

/**
 * Freshness of the address's Sparky, from when its smart meter last reported on
 * the live P1 stream (`smartMeter.lastSentAt` on the group address listing, so
 * no extra requests). No smart meter or no report yet counts as inactive.
 */
function sparkyStatus(address: GroupAddressDto): { status: SparkyStatus; lastElectricityTime: string | null } {
  if (!address.sparky?.serialNumber) return { status: 'none', lastElectricityTime: null }
  const lastSentAt = address.smartMeter?.lastSentAt ?? null
  return { status: deriveSparkyStatus(true, lastSentAt), lastElectricityTime: lastSentAt }
}

/** Group-wide "All Solar Inverters" report — one row per inverter. */
export function useAllSolarInvertersReport(groupUuid: string | null) {
  const fetchRows = useCallback(async (address: GroupAddressDto, signal: AbortSignal) => {
    const invRes = await solarInvertersControllerListV2(address.uuid, undefined, signal)
    return buildRows(address, invRes.results ?? [], sparkyStatus(address))
  }, [])

  return useAddressReport<SolarInverterReportRow>(groupUuid, 'allSolarInverters', fetchRows)
}
