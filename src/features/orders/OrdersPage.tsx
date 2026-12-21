import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  ArrowRightOnRectangleIcon,
  CheckCircleIcon,
  MagnifyingGlassIcon,
  MapPinIcon,
  PlusIcon,
} from '@heroicons/react/24/outline'
import { PageHeader } from '@/components/PageHeader'
import { DataState } from '@/components/common/DataState'
import { Pagination } from '@/components/common/Pagination'
import { Spinner } from '@/components/common/Spinner'
import { ExportCsvButton } from '@/components/common/ExportCsvButton'
import { useOrderAuthStore } from '@/store/orderAuth'
import { useContextStore } from '@/store/context'
import { useCanLookupAddresses } from '@/store/auth'
import { useGroupAddresses } from '@/hooks/useGroupAddresses'
import {
  getAllOrders,
  knownSkus,
  orderAddress,
  orderAddressLine,
  orderCustomerName,
  orderSearchText,
  orderSerials,
  type Order,
} from '@/api/orderClient'
import type { GroupAddressDto } from '@/api/generated/model'
import { fmtDate, shortId } from '@/utils/format'
import { cn } from '@/utils/cn'
import { formatBoxCode } from '@/utils/sparky'
import { StatusChip } from './StatusChip'
import { OrderDetailDrawer } from './OrderDetailDrawer'
import { ResendOrderDialog } from './ResendOrderDialog'
import { OrdersFunnel } from './OrdersFunnel'
import { OrderCohortTable } from './OrderCohortTable'
import { buildActivationCurves, buildWeeklyCohorts } from './orderCohorts'
import { AssetConnectionControls } from './AssetConnectionControls'
import { useAssetCheck } from './useAssetCheck'
import { ASSET_SOURCES, connectedAddressUuids, type AssetScope, type AssetSource } from './assetConnections'
import { OrderDateRangeFilter } from './OrderDateRangeFilter'
import { filterByCreatedAt, type OrderDateRange } from './orderDateRange'
import { ActivationSourceBar, type ActivationMode } from './ActivationSourceBar'
import { useSparkyLookup } from './useSparkyLookup'
import { addressFromLookup } from './sparkyLookup'

const PAGE_SIZE = 20
const STALE_DAYS = 5
const STALE_MS = STALE_DAYS * 24 * 60 * 60 * 1000
/** Cohort weeks that ended less than this long ago are still maturing; also the activation window in days. */
const COHORT_MATURING_DAYS = 14
const norm = (s: string) => s.trim().toUpperCase()

type OrderFilter = 'all' | 'fulfilled' | 'pending' | 'activated' | 'stale'

const orderIsActivated = (order: Order, activated: Set<string>) =>
  orderSerials(order).some((s) => activated.has(norm(s.serial)))

/** Shipped (fulfilled) but not activated, and ordered more than 5 days ago. */
const orderIsStale = (order: Order, activated: Set<string>, threshold: number) =>
  order.status === 'fulfilled' &&
  orderSerials(order).length > 0 &&
  !orderIsActivated(order, activated) &&
  new Date(order.createdAt).getTime() < threshold

const schema = z.object({ email: z.string().email(), password: z.string().min(1) })
type FormValues = z.infer<typeof schema>

export function OrdersPage() {
  const { t } = useTranslation()
  const { connected, user, expired, login, disconnect } = useOrderAuthStore()
  const { groupUuid } = useContextStore()
  const setAddress = useContextStore((s) => s.setAddress)
  const navigate = useNavigate()
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<Order | null>(null)
  const [resendOrder, setResendOrder] = useState<Order | null>(null)
  const [newOrderOpen, setNewOrderOpen] = useState(false)
  const [filter, setFilter] = useState<OrderFilter>('all')
  const [search, setSearch] = useState('')
  const [dateRange, setDateRange] = useState<OrderDateRange>({ preset: 'all', from: '', to: '' })

  const ordersQuery = useQuery({
    queryKey: ['all-orders'],
    queryFn: ({ signal }) => getAllOrders(signal),
    enabled: connected,
  })
  const allOrders = useMemo(() => ordersQuery.data?.orders ?? [], [ordersQuery.data])
  // Every webshop order ID in use, so a resend gets a fresh one.
  const takenIds = useMemo(() => new Set(allOrders.map((o) => o.webshopOrderId)), [allOrders])
  const skus = useMemo(() => knownSkus(allOrders), [allOrders])
  // Everything on the page (funnel, chip counts, list, CSV) works on the orders
  // created within the selected date range.
  const orders = useMemo(() => filterByCreatedAt(allOrders, dateRange), [allOrders, dateRange])

  // --- Activation source ---
  // Group: a shipped serial is activated when it shows up in the selected
  // group's addresses. Sparky lookup (Admin/Support only): for Sparkies outside
  // any group, each box code is looked up in Ampere on demand.
  const canLookup = useCanLookupAddresses()
  const [modePref, setModePref] = useState<ActivationMode | null>(null)
  const mode: ActivationMode = canLookup ? (modePref ?? (groupUuid ? 'group' : 'lookup')) : 'group'
  // Lookups cost one request per Sparky, so entering lookup mode narrows an
  // "all time" range to the last 30 days (widen it to look up more).
  const prevMode = useRef<ActivationMode>('group')
  useEffect(() => {
    if (mode === 'lookup' && prevMode.current !== 'lookup')
      setDateRange((r) => (r.preset === 'all' ? { ...r, preset: 'last30' } : r))
    prevMode.current = mode
  }, [mode])

  const lookup = useSparkyLookup()
  const rangeBoxCodes = useMemo(
    () => orders.filter((o) => o.status === 'fulfilled').flatMap((o) => orderSerials(o).map((s) => s.serial)),
    [orders],
  )
  const { coverage: lookupCoverageOf } = lookup
  const lookupCoverage = useMemo(() => lookupCoverageOf(rangeBoxCodes), [lookupCoverageOf, rangeBoxCodes])

  // Map each serial/box-code → its Ampere address, so a shipped serial can be
  // flagged as activated and linked straight to its Ampere address.
  const { addresses } = useGroupAddresses(groupUuid, connected && !!groupUuid && mode === 'group')
  const addressBySerial = useMemo(() => {
    const m = new Map<string, GroupAddressDto>()
    if (mode === 'lookup') {
      for (const entry of Object.values(lookup.entries)) {
        if (!entry.linked) continue
        const a = addressFromLookup(entry)
        m.set(norm(entry.boxCode), a)
        if (entry.sparky.serialNumber) m.set(norm(entry.sparky.serialNumber), a)
      }
      return m
    }
    for (const a of addresses) {
      if (a.sparky?.boxCode) m.set(norm(formatBoxCode(a.sparky.boxCode)), a)
      if (a.sparky?.serialNumber) m.set(norm(a.sparky.serialNumber), a)
      if (a.flint?.serialNumber) m.set(norm(a.flint.serialNumber), a)
    }
    return m
  }, [mode, addresses, lookup.entries])
  // Activation figures need a group, or every shipped Sparky in range looked up.
  const hasActivation = mode === 'group' ? !!groupUuid : lookupCoverage.unseen.length === 0
  const pickHint = mode === 'lookup' ? t('orders.lookupNeeded') : undefined
  const activated = useMemo(() => new Set(addressBySerial.keys()), [addressBySerial])
  // When each serial was activated: the Sparky's link to its address (the
  // address's creation for a Flint, which has no link time of its own).
  const activatedAt = useMemo(() => {
    const m = new Map<string, number>()
    for (const [serial, a] of addressBySerial) {
      const t = new Date(a.sparky?.connectedAt ?? a.createdAt).getTime()
      if (!Number.isNaN(t)) m.set(serial, t)
    }
    return m
  }, [addressBySerial])

  // --- Connected assets (on demand) ---
  // Only addresses whose Sparky shipped in one of these orders are checked —
  // across all orders, so changing the date filter needs no re-check.
  const activatedAddresses = useMemo(() => {
    const byUuid = new Map<string, GroupAddressDto>()
    for (const o of allOrders) {
      for (const { serial } of orderSerials(o)) {
        const a = addressBySerial.get(norm(serial))
        if (a) byUuid.set(a.uuid, a)
      }
    }
    return [...byUuid.values()]
  }, [allOrders, addressBySerial])
  const assetCheck = useAssetCheck(groupUuid, mode === 'lookup')
  const [assetScope, setAssetScope] = useState<AssetScope>('inverters')
  const [assetSources, setAssetSources] = useState<Set<AssetSource>>(() => new Set(ASSET_SOURCES))
  const toggleAssetSource = (source: AssetSource) =>
    setAssetSources((prev) => {
      const next = new Set(prev)
      if (next.has(source)) next.delete(source)
      else next.add(source)
      return next
    })
  // Serials whose address has a fresh asset matching the toggles; undefined
  // until a check covers the selected scope (which hides the column/stage).
  const connectedSerials = useMemo(() => {
    const result = assetCheck.result
    if (!result || (result.scope === 'inverters' && assetScope === 'all')) return undefined
    const uuids = connectedAddressUuids(result.assets, assetSources, assetScope)
    const out = new Set<string>()
    for (const [serial, a] of addressBySerial) if (uuids.has(a.uuid)) out.add(serial)
    return out
  }, [assetCheck.result, assetScope, assetSources, addressBySerial])

  // Analytics over the (date-filtered) order set.
  const stats = useMemo(() => {
    const threshold = Date.now() - STALE_MS
    const total = orders.length
    const fulfilled = orders.filter((o) => o.status === 'fulfilled')
    const pending = orders.filter((o) => o.status === 'pending').length
    const fulfilledSerials = fulfilled.flatMap((o) => orderSerials(o).map((s) => s.serial))
    const activatedCount = fulfilledSerials.filter((s) => activated.has(norm(s))).length
    const connectedCount = connectedSerials
      ? fulfilledSerials.filter((s) => activated.has(norm(s)) && connectedSerials.has(norm(s))).length
      : undefined
    const stale = orders.filter((o) => orderIsStale(o, activated, threshold)).length
    return {
      total,
      pending,
      fulfilled: fulfilled.length,
      sparkies: fulfilledSerials.length,
      activated: activatedCount,
      stale,
      connected: connectedCount,
    }
  }, [orders, activated, connectedSerials])

  // Weekly created-date cohorts over the same (date-filtered) order set.
  const cohorts = useMemo(
    () =>
      buildWeeklyCohorts(orders, activated, {
        maturingDays: COHORT_MATURING_DAYS,
        windowDays: COHORT_MATURING_DAYS,
        connected: connectedSerials,
        activatedAt,
      }),
    [orders, activated, connectedSerials, activatedAt],
  )
  const activationCurves = useMemo(
    () => buildActivationCurves(orders, activated, activatedAt),
    [orders, activated, activatedAt],
  )

  const jumpToAddress = (serial: string) => {
    const rec = addressBySerial.get(norm(serial))
    if (!rec) return
    setAddress(rec.uuid, rec)
    setSelected(null)
    navigate('/devices')
  }

  // Counts per filter (for the chip badges).
  const counts = useMemo(() => {
    const threshold = Date.now() - STALE_MS
    return {
      all: orders.length,
      fulfilled: orders.filter((o) => o.status === 'fulfilled').length,
      pending: orders.filter((o) => o.status === 'pending').length,
      activated: orders.filter((o) => orderIsActivated(o, activated)).length,
      stale: orders.filter((o) => orderIsStale(o, activated, threshold)).length,
    }
  }, [orders, activated])

  // Apply the active status/activation filter, then the free-text search.
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const threshold = Date.now() - STALE_MS
    return orders.filter((o) => {
      if (filter === 'fulfilled' && o.status !== 'fulfilled') return false
      if (filter === 'pending' && o.status !== 'pending') return false
      if (filter === 'activated' && !orderIsActivated(o, activated)) return false
      if (filter === 'stale' && !orderIsStale(o, activated, threshold)) return false
      if (q && !orderSearchText(o).includes(q)) return false
      return true
    })
  }, [orders, filter, search, activated])

  // CSV rows for the current (filtered) result set.
  const csvRows = useMemo(
    () =>
      filtered.map((o) => ({
        webshopOrderId: o.webshopOrderId,
        montaOrderId: o.montaOrderId ?? '',
        status: o.status,
        createdAt: o.createdAt,
        fulfilledAt: o.fulfilledAt ?? '',
        recipient: orderCustomerName(o),
        email: orderAddress(o)?.emailAddress ?? '',
        address: orderAddressLine(o),
        serials: orderSerials(o)
          .map((s) => s.serial)
          .join(' '),
        activated: orderSerials(o).some((s) => activated.has(norm(s.serial))) ? 'yes' : 'no',
      })),
    [filtered, activated],
  )

  // Reset to the first page whenever the result set changes.
  useEffect(() => setPage(1), [filter, search, dateRange])

  // Client-side pagination over the filtered set.
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const pageOrders = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  // --- Connect form ---
  const [serverError, setServerError] = useState('')
  const [remember, setRemember] = useState(true)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) })

  const onConnect = async (values: FormValues) => {
    setServerError('')
    try {
      await login(values.email, values.password, remember)
    } catch (err: any) {
      setServerError(err?.response?.data?.message || t('orders.connectError'))
    }
  }

  if (!connected) {
    return (
      <div className="space-y-8">
        <PageHeader eyebrow={t('orders.eyebrow')} title={t('orders.title')} subtitle={t('orders.subtitle')} hideInspector />
        <div className="card max-w-md p-6">
          <h2 className="text-lg font-bold text-dark-blue">{t('orders.connectTitle')}</h2>
          {expired && (
            <p className="mt-3 rounded-xl bg-yellow/15 px-3 py-2 text-13 text-dark-blue">
              {t('orders.sessionExpired')}
            </p>
          )}
          <p className="mt-2 text-13 leading-160 text-text-gray">{t('orders.connectBody')}</p>
          <form onSubmit={handleSubmit(onConnect)} className="mt-5 space-y-4">
            <div>
              <label className="label" htmlFor="order-email">
                {t('auth.email')}
              </label>
              <input id="order-email" type="email" autoComplete="email" className="input" {...register('email')} />
              {errors.email && <p className="mt-1 text-13 text-red">{errors.email.message}</p>}
            </div>
            <div>
              <label className="label" htmlFor="order-password">
                {t('auth.password')}
              </label>
              <input
                id="order-password"
                type="password"
                autoComplete="current-password"
                className="input"
                {...register('password')}
              />
              {errors.password && <p className="mt-1 text-13 text-red">{errors.password.message}</p>}
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-13 text-text-gray">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="size-4 rounded border-beige-2 text-dark-purple focus:ring-dark-purple"
              />
              {t('auth.rememberMe')}
            </label>
            {serverError && <p className="rounded-xl bg-red/10 px-3 py-2 text-13 text-red">{serverError}</p>}
            <button type="submit" className="btn-primary w-full" disabled={isSubmitting}>
              {isSubmitting && <Spinner className="size-4 border-beige border-t-white" />}
              {isSubmitting ? t('orders.connecting') : t('orders.connect')}
            </button>
          </form>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t('orders.eyebrow')}
        title={t('orders.title')}
        subtitle={user?.email ? t('orders.connectedAs', { email: user.email }) : t('orders.subtitle')}
        primaryCall={{ method: 'GET', url: '/api/v1/orders' }}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn-primary" onClick={() => setNewOrderOpen(true)}>
              <PlusIcon className="size-4" />
              {t('orders.newOrder')}
            </button>
            <button className="btn-secondary" onClick={disconnect}>
              <ArrowRightOnRectangleIcon className="size-4" />
              {t('orders.disconnect')}
            </button>
          </div>
        }
      />

      {/* Analytics funnel: order → fulfilled → activated */}
      <OrderDateRangeFilter range={dateRange} onChange={setDateRange} />

      {canLookup && (
        <ActivationSourceBar
          mode={mode}
          onModeChange={setModePref}
          total={new Set(rangeBoxCodes.map(norm)).size}
          unseen={lookupCoverage.unseen.length}
          notLinked={lookupCoverage.notLinked.length}
          status={lookup.status}
          progress={lookup.progress}
          failed={lookup.failed}
          error={lookup.error}
          checkedAt={lookup.checkedAt}
          onLookup={(recheck) => lookup.run(rangeBoxCodes, recheck)}
          onCancel={lookup.cancel}
        />
      )}

      <AssetConnectionControls
        hasGroup={hasActivation}
        perAddressInverters={mode === 'lookup'}
        unavailableHint={mode === 'lookup' ? t('orders.lookupNeededAssets') : undefined}
        addressCount={activatedAddresses.length}
        scope={assetScope}
        onScopeChange={setAssetScope}
        sources={assetSources}
        onToggleSource={toggleAssetSource}
        status={assetCheck.status}
        progress={assetCheck.progress}
        result={assetCheck.result}
        error={assetCheck.error}
        onCheck={() => assetCheck.run(activatedAddresses, assetScope)}
        onCancel={assetCheck.cancel}
      />

      <OrdersFunnel stats={stats} hasGroup={hasActivation} pickHint={pickHint} loading={ordersQuery.isLoading} />

      <OrderCohortTable
        cohorts={cohorts}
        hasGroup={hasActivation}
        pickHint={pickHint}
        loading={ordersQuery.isLoading}
        maturingDays={COHORT_MATURING_DAYS}
        curves={activationCurves}
        showConnected={hasActivation && connectedSerials != null}
      />

      {/* Search + filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative sm:max-w-sm sm:flex-1">
          <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-text-gray" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('orders.searchPlaceholder')}
            className="input pl-10"
            aria-label={t('orders.searchPlaceholder')}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(['all', 'fulfilled', 'pending', 'activated', 'stale'] as const).map((key) => {
            const disabled = (key === 'activated' || key === 'stale') && !hasActivation
            const active = filter === key
            return (
              <button
                key={key}
                type="button"
                disabled={disabled}
                onClick={() => setFilter(key)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-13 font-semibold transition-colors',
                  active
                    ? 'bg-dark-purple text-white'
                    : 'border border-beige-2 bg-white text-text-gray hover:bg-light-purple-3 hover:text-dark-purple',
                  disabled && 'cursor-not-allowed opacity-40 hover:bg-white hover:text-text-gray',
                )}
                title={disabled ? (pickHint ?? t('orders.funnelPickGroup')) : undefined}
              >
                {t(`orders.filter_${key}`)}
                <span className={cn('text-11 font-bold', active ? 'text-white/80' : 'text-text-gray')}>
                  {counts[key]}
                </span>
              </button>
            )
          })}
          <span className="mx-1 hidden h-5 w-px bg-beige-2 sm:block" />
          <ExportCsvButton rows={csvRows} filename={`orders-${filter}.csv`} />
        </div>
      </div>

      <DataState
        isLoading={ordersQuery.isLoading}
        error={ordersQuery.error}
        isEmpty={filtered.length === 0}
        emptyMessage={allOrders.length === 0 ? t('orders.empty') : t('common.noResults')}
        onRetry={() => ordersQuery.refetch()}
      >
        <div className="space-y-4">
          {pageOrders.map((order) => (
            <OrderCard
              key={order.id}
              order={order}
              activated={activated}
              hasGroup={hasActivation}
              onOpen={() => setSelected(order)}
              onJump={jumpToAddress}
            />
          ))}
        </div>
        <Pagination page={page} pageCount={pageCount} onChange={setPage} />
      </DataState>

      <OrderDetailDrawer
        order={selected}
        onClose={() => setSelected(null)}
        activated={activated}
        hasGroup={hasActivation}
        onJump={jumpToAddress}
        onResend={(order) => {
          setSelected(null)
          setResendOrder(order)
        }}
      />

      <ResendOrderDialog
        order={resendOrder}
        isNew={newOrderOpen}
        takenIds={takenIds}
        skus={skus}
        onClose={() => {
          setResendOrder(null)
          setNewOrderOpen(false)
        }}
      />
    </div>
  )
}

function OrderCard({
  order,
  activated,
  hasGroup,
  onOpen,
  onJump,
}: {
  order: Order
  activated: Set<string>
  hasGroup: boolean
  onOpen: () => void
  onJump: (serial: string) => void
}) {
  const { t } = useTranslation()
  const serials = orderSerials(order)
  const name = orderCustomerName(order)
  const addressLine = orderAddressLine(order)
  return (
    <button
      type="button"
      onClick={onOpen}
      className="card block w-full p-5 text-left transition-shadow hover:shadow-lg"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-semibold text-dark-blue">{name || order.webshopOrderId || shortId(order.id)}</p>
          {addressLine && <p className="truncate text-13 text-text-gray">{addressLine}</p>}
          <p className="text-11 text-text-gray">
            {t('orders.created')} {fmtDate(order.createdAt)}
            {' · '}
            <span className="font-mono">{order.webshopOrderId || shortId(order.id)}</span>
            {order.montaOrderId ? ` · ${t('orders.montaOrder')} ${order.montaOrderId}` : ''}
          </p>
        </div>
        <StatusChip status={order.status} />
      </div>

      {serials.length > 0 && (
        <div className="mt-4">
          <ul className="divide-y divide-beige-2/60">
            {serials.map(({ product, serial }) => {
              const isActive = activated.has(norm(serial))
              return (
                <li key={`${product}-${serial}`} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                  <span className="min-w-0 truncate font-mono text-13 text-dark-blue">{serial}</span>
                  <div className="flex items-center gap-2">
                    {hasGroup &&
                      (isActive ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-light-green px-2 py-0.5 text-11 font-bold text-green">
                          <CheckCircleIcon className="size-3.5" />
                          {t('orders.activated')}
                        </span>
                      ) : (
                        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-11 font-bold text-gray-500">
                          {t('orders.notActivated')}
                        </span>
                      ))}
                    {isActive && (
                      <span
                        role="button"
                        tabIndex={0}
                        className="btn-ghost text-12 text-dark-purple"
                        onClick={(e) => {
                          e.stopPropagation()
                          onJump(serial)
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.stopPropagation()
                            onJump(serial)
                          }
                        }}
                      >
                        <MapPinIcon className="size-4" />
                        {t('orders.viewInAmpere')}
                      </span>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </button>
  )
}
