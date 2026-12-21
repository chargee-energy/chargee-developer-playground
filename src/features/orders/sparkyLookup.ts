import { isAxiosError } from 'axios'
import { sparkyControllerGetSparkyDetailsByBoxCodeV2 } from '@/api/generated/sparky/sparky'
import type { GroupAddressDto, SparkyDto } from '@/api/generated/model'
import { mapWithConcurrency } from '@/utils/concurrency'

const norm = (s: string) => s.trim().toUpperCase()

/** One looked-up Sparky: linked to an address, or not (yet). */
export type SparkyLookupEntry = { linked: true; sparky: SparkyDto; boxCode: string } | { linked: false }

/** Lookups keyed by normalized box code (the serial on an order). */
export type SparkyLookupMap = Record<string, SparkyLookupEntry>

const CONCURRENCY = 4
const STAGGER_MS = 60

/**
 * Looks up each box code with Ampere's `POST /api/v2/sparkies/box-code`.
 * Ampere refuses (403) a Sparky that has no address, and only Admin/Support
 * may read Sparkies outside their groups, so for those roles a 403 or 404
 * means "not activated". Other failures are counted, not stored, so the next
 * run retries them. A cancelled run returns what it looked up so far.
 */
export async function lookupSparkies(
  boxCodes: string[],
  signal: AbortSignal,
  onProgress?: (done: number, total: number) => void,
): Promise<{ entries: SparkyLookupMap; failed: number; aborted: boolean }> {
  const entries: SparkyLookupMap = {}
  let failed = 0
  try {
    await mapWithConcurrency(
      boxCodes,
      CONCURRENCY,
      async (boxCode) => {
        try {
          const sparky = await sparkyControllerGetSparkyDetailsByBoxCodeV2({ boxCode }, undefined, signal)
          entries[norm(boxCode)] = sparky?.addressUuid ? { linked: true, sparky, boxCode } : { linked: false }
        } catch (err) {
          if (signal.aborted) throw err
          const status = isAxiosError(err) ? err.response?.status : undefined
          if (status === 403 || status === 404) entries[norm(boxCode)] = { linked: false }
          else failed++
        }
      },
      { signal, minDelayMs: STAGGER_MS, onProgress },
    )
  } catch (err) {
    // Cancelled: keep what was looked up so far.
    if (!signal.aborted) throw err
    return { entries, failed, aborted: true }
  }
  return { entries, failed, aborted: false }
}

/**
 * A minimal group-address record for a looked-up Sparky, so the rest of the
 * page (activation, asset check, "View in Ampere") works as in group mode.
 */
export function addressFromLookup(entry: Extract<SparkyLookupEntry, { linked: true }>): GroupAddressDto {
  const { sparky, boxCode } = entry
  return {
    uuid: sparky.addressUuid,
    sparky: {
      uuid: sparky.uuid,
      serialNumber: sparky.serialNumber,
      boxCode,
      connectedAt: sparky.connectedAt,
      disconnectedAt: sparky.disconnectedAt,
      updatedAt: sparky.updatedAt,
      createdAt: sparky.createdAt,
    },
    smartMeter: null,
    flint: null,
    createdAt: sparky.connectedAt,
    updatedAt: null,
  }
}
