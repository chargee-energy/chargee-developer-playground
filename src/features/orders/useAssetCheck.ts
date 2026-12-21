import { useCallback, useEffect, useRef, useState } from 'react'
import type { GroupAddressDto } from '@/api/generated/model'
import { AbortedError } from '@/utils/concurrency'
import { useReportCache } from '@/store/reportCache'
import { checkConnectedAssets, type AssetCheckResult, type AssetScope } from './assetConnections'

export type AssetCheckStatus = 'idle' | 'running' | 'done' | 'error' | 'cancelled'

const cacheKey = (groupUuid: string) => `orderAssetCheck:${groupUuid}`

/**
 * The connected-asset check runs only on demand (it can mean four requests per
 * activated address). The last result per group is kept in the report cache,
 * so leaving and returning to Orders doesn't lose it.
 */
export function useAssetCheck(groupUuid: string | null) {
  const setEntry = useReportCache((s) => s.setEntry)
  const read = (g: string | null) => (g ? useReportCache.getState().getEntry<AssetCheckResult>(cacheKey(g))?.data : undefined)

  const [result, setResult] = useState<AssetCheckResult | undefined>(() => read(groupUuid))
  const [status, setStatus] = useState<AssetCheckStatus>(() => (read(groupUuid) ? 'done' : 'idle'))
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [error, setError] = useState<unknown>(null)
  const abortRef = useRef<AbortController | null>(null)

  // A different group has its own (or no) result.
  useEffect(() => {
    abortRef.current?.abort()
    abortRef.current = null
    const cached = read(groupUuid)
    setResult(cached)
    setStatus(cached ? 'done' : 'idle')
    setProgress({ done: 0, total: 0 })
    setError(null)
  }, [groupUuid])

  const run = useCallback(
    async (addresses: GroupAddressDto[], scope: AssetScope) => {
      if (!groupUuid) return
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      setStatus('running')
      setError(null)
      setProgress({ done: 0, total: scope === 'all' ? addresses.length * 4 : 0 })
      try {
        const next = await checkConnectedAssets(groupUuid, addresses, scope, controller.signal, (done, total) =>
          setProgress({ done, total }),
        )
        if (abortRef.current !== controller) return
        setResult(next)
        setStatus('done')
        setEntry(cacheKey(groupUuid), next, next.checkedAt)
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
    [groupUuid, setEntry, result],
  )

  const cancel = useCallback(() => abortRef.current?.abort(), [])

  return { result, status, progress, error, run, cancel }
}
