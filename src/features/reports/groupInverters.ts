import { groupControllerGetGroupSolarInvertersV2 } from '@/api/generated/groups/groups'
import type { GroupSolarInverterDto } from '@/api/generated/model'
import { mapWithConcurrency } from '@/utils/concurrency'
import type { IntegrationPath } from './reportConnection'

const PAGE = 1000
const PAGE_CONCURRENCY = 4

/** Every solar inverter in the group from the paged group endpoint. */
export async function loadGroupInverters(groupUuid: string, signal: AbortSignal): Promise<GroupSolarInverterDto[]> {
  const first = await groupControllerGetGroupSolarInvertersV2(groupUuid, { limit: PAGE, offset: 0 }, undefined, signal)
  const total = first.meta?.total ?? 0
  const offsets = Array.from({ length: Math.max(0, Math.ceil(total / PAGE) - 1) }, (_, i) => (i + 1) * PAGE)
  const rest = await mapWithConcurrency(
    offsets,
    PAGE_CONCURRENCY,
    (offset) =>
      groupControllerGetGroupSolarInvertersV2(groupUuid, { limit: PAGE, offset }, undefined, signal).then(
        (r) => r.results ?? [],
      ),
    { signal },
  )
  return [...(first.results ?? []), ...rest.flat()]
}

/**
 * Integration path per inverter uuid. Only the group endpoint says whether an
 * inverter is read locally or through a cloud vendor, so the per-address
 * reports look it up here once per run. A failure gives an empty map: those
 * inverters then fall back to the flags-only rule.
 */
export async function loadInverterIntegrations(
  groupUuid: string,
  signal: AbortSignal,
): Promise<Map<string, IntegrationPath>> {
  try {
    const inverters = await loadGroupInverters(groupUuid, signal)
    return new Map(inverters.map((i) => [i.inverterUuid, i.connectionType]))
  } catch (err) {
    if (signal.aborted) throw err
    return new Map()
  }
}
