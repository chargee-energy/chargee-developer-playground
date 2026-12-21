import { useCallback, useEffect, useRef, useState } from 'react'
import type { GroupAddressDto } from '@/api/generated/model'
import { AbortedError } from '@/utils/concurrency'
import { useReportCache } from '@/store/reportCache'
import { assetCheckRequests, checkConnectedAssets, type AssetCheckResult, type AssetScope } from './assetConnections'

export type AssetCheckStatus = 'idle' | 'running' | 'done' | 'error' | 'cancelled'

/** Cache key per group, or one for Sparky lookup mode; null when neither applies. */
const cacheKeyFor = (groupUuid: string | null, lookup: boolean) =>
  lookup ? 'orderAssetCheck:lookup' : groupUuid ? `orderAssetCheck:${groupUuid}` : null

/**
 * The connected-asset check runs only on demand (it can mean four requests per
 * activated address). The last result per group (and for Sparky lookup mode,
 * `lookup`) is kept in the report cache, so leaving Orders doesn't lose it.
 * In lookup mode there is no group, so inverters are checked per address.
 */
export function useAssetCheck(groupUuid: string | null, lookup = false) {
  const setEntry = useReportCache((s) => s.setEntry)
  const key = cacheKeyFor(groupUuid, lookup)
  const read = (k: string | null) => (k ? useReportCache.getState().getEntry<AssetCheckResult>(k)?.data : undefined)

  const [result, setResult] = useState<AssetCheckResult | undefined>(() => read(key))
  const [status, setStatus] = useState<AssetCheckStatus>(() => (read(key) ? 'done' : 'idle'))
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [error, setError] = useState<unknown>(null)
  const abortRef = useRef<AbortController | null>(null)

  // A different group (or mode) has its own (or no) result.
  useEffect(() => {
    abortRef.current?.abort()
    abortRef.current = null
    const cached = read(key)
    setResult(cached)
    setStatus(cached ? 'done' : 'idle')
    setProgress({ done: 0, total: 0 })
    setError(null)
  }, [key])

  const run = useCallback(
    async (addresses: GroupAddressDto[], scope: AssetScope) => {
      if (!key) return
      const group = lookup ? null : groupUuid
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      setStatus('running')
      setError(null)
      setProgress({ done: 0, total: assetCheckRequests(!!group, addresses.length, scope) })
      try {
        const next = await checkConnectedAssets(group, addresses, scope, controller.signal, (done, total) =>
          setProgress({ done, total }),
        )
        if (abortRef.current !== controller) return
        setResult(next)
        setStatus('done')
        setEntry(key, next, next.checkedAt)
      } catch (err) {
        // Superseded by a newer run or a group switch: leave that state alone.
        if (abortRef.current !== controller) return
        if (err instanceof AbortedError || controller.signal.aborted) {
          setStatus(result ? 'done' : 'cancelled')
        } else {
          setError(err)
          setStatus('error')
        }
      }
    },
    [key, groupUuid, lookup, setEntry, result],
  )

  const cancel = useCallback(() => abortRef.current?.abort(), [])

  return { result, status, progress, error, run, cancel }
}
