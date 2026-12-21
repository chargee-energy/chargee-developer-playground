import { useCallback, useRef, useState } from 'react'
import { AbortedError } from '@/utils/concurrency'
import { useReportCache } from '@/store/reportCache'
import { lookupSparkies, type SparkyLookupMap } from './sparkyLookup'

export type SparkyLookupStatus = 'idle' | 'running' | 'done' | 'error' | 'cancelled'

const CACHE_KEY = 'orderSparkyLookup'

const norm = (s: string) => s.trim().toUpperCase()

/**
 * On-demand activation lookup for Sparkies outside any group: one request per
 * box code. Results accumulate in the report cache, so widening the date
 * range only looks up the Sparkies not seen yet. Not-linked ones can be
 * re-checked on request, since they may have been activated since.
 */
export function useSparkyLookup() {
  const setEntry = useReportCache((s) => s.setEntry)
  const read = () => useReportCache.getState().getEntry<SparkyLookupMap>(CACHE_KEY)

  const [entries, setEntries] = useState<SparkyLookupMap>(() => read()?.data ?? {})
  const [checkedAt, setCheckedAt] = useState<string | null>(() => read()?.generatedAt ?? null)
  const [status, setStatus] = useState<SparkyLookupStatus>('idle')
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [failed, setFailed] = useState(0)
  const [error, setError] = useState<unknown>(null)
  const abortRef = useRef<AbortController | null>(null)

  /** Of `boxCodes`: never looked up, and looked up but not linked (worth re-checking later). */
  const coverage = useCallback(
    (boxCodes: string[]) => {
      const unique = [...new Set(boxCodes.map(norm))]
      return {
        unseen: unique.filter((b) => !entries[b]),
        notLinked: unique.filter((b) => entries[b] && !entries[b].linked),
      }
    },
    [entries],
  )

  const run = useCallback(
    /** Looks up the unseen box codes; with `recheck`, also the ones not linked last time. */
    async (boxCodes: string[], recheck = false) => {
      const { unseen, notLinked } = coverage(boxCodes)
      const todo = recheck ? [...unseen, ...notLinked] : unseen
      if (todo.length === 0) return
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      setStatus('running')
      setError(null)
      setFailed(0)
      setProgress({ done: 0, total: todo.length })
      try {
        const res = await lookupSparkies(todo, controller.signal, (done, total) => {
          if (abortRef.current === controller) setProgress({ done, total })
        })
        // Always keep what was looked up, even from a cancelled or superseded run.
        const merged = { ...(read()?.data ?? {}), ...res.entries }
        const stamp = new Date().toISOString()
        setEntry(CACHE_KEY, merged, stamp)
        setEntries(merged)
        if (abortRef.current !== controller) return
        setCheckedAt(stamp)
        setFailed(res.failed)
        setStatus(res.aborted ? 'cancelled' : 'done')
      } catch (err) {
        if (abortRef.current !== controller) return
        if (err instanceof AbortedError || controller.signal.aborted) setStatus('cancelled')
        else {
          setError(err)
          setStatus('error')
        }
      }
    },
    [coverage, setEntry],
  )

  const cancel = useCallback(() => abortRef.current?.abort(), [])

  return { entries, checkedAt, status, progress, failed, error, coverage, run, cancel }
}
