import Axios, { type AxiosError } from 'axios'
import { useInspectorStore, nextCallId, type ApiCall } from '@/store/inspector'
import { mapWithConcurrency } from '@/utils/concurrency'

// The Order fulfillment API is a separate service with its own credentials and
// token (independent of the Ampere session).
const ORDER_ORIGIN = import.meta.env.VITE_ORDER_API_URL || 'https://order-api.chargee.io'

// The token of the active Order API account. The account store (which keeps
// the saved accounts and which one is active) sets it; this module only sends it.
let activeToken: string | null = null

export const getOrderToken = () => activeToken

export function setOrderToken(token: string | null) {
  activeToken = token
}

/** When a JWT expires (its `exp` claim, in ms), or null if it cannot be read. */
export function orderTokenExpiry(token: string): number | null {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null
  } catch {
    return null
  }
}

// The Order API hands out no refresh token, so an expired one can only be
// replaced by connecting again. Listeners get the token that was rejected, so
// they expire the account it belongs to even if another one is active by now.
const expiryListeners = new Set<(token: string) => void>()

export function onOrderSessionExpired(fn: (token: string) => void) {
  expiryListeners.add(fn)
  return () => expiryListeners.delete(fn)
}

export const ORDER_AXIOS = Axios.create({
  baseURL: ORDER_ORIGIN,
  headers: { 'Content-Type': 'application/json' },
})

ORDER_AXIOS.interceptors.request.use((config) => {
  const token = getOrderToken()
  if (token) config.headers.Authorization = `Bearer ${token}`
  ;(config as any).__startedAt = performance.now()
  return config
})

// Mirror order-API calls into the shared API Inspector (raw + cURL).
function record(cfg: any, partial: Omit<ApiCall, 'id' | 'method' | 'url' | 'fullUrl' | 'durationMs' | 'startedAt'>) {
  useInspectorStore.getState().record({
    id: nextCallId(),
    method: (cfg.method ?? 'get').toUpperCase(),
    url: cfg.url ?? '',
    fullUrl: `${cfg.baseURL ?? ''}${cfg.url ?? ''}`,
    params: cfg.params,
    durationMs: cfg.__startedAt ? Math.round(performance.now() - cfg.__startedAt) : 0,
    startedAt: new Date().toISOString(),
    ...partial,
  })
}

ORDER_AXIOS.interceptors.response.use(
  (response) => {
    record(response.config, { status: response.status, statusText: response.statusText, response: response.data })
    return response
  },
  (error: AxiosError) => {
    record(error.config ?? {}, {
      status: error.response?.status ?? null,
      statusText: error.response?.statusText,
      response: error.response?.data,
      error: error.message,
    })
    const sent = String(error.config?.headers?.Authorization ?? '').replace(/^Bearer /, '')
    if (error.response?.status === 401 && sent && !error.config?.url?.includes('/auth/login')) {
      for (const fn of expiryListeners) fn(sent)
    }
    return Promise.reject(error)
  },
)

// --- Types ---------------------------------------------------------------
export interface OrderUser {
  id: string
  email: string
  firstName?: string
  lastName?: string
  montaApiUsername?: string
}

export interface OrderLoginResponse {
  accessToken: string
  user: OrderUser
}

export interface OrderAddress {
  firstName?: string | null
  lastName?: string | null
  street?: string | null
  houseNumber?: string | null
  houseNumberAddition?: string | null
  postalCode?: string | null
  city?: string | null
  countryCode?: string | null
  emailAddress?: string | null
}

export interface OrderLine {
  sku: string
  orderedQuantity?: number
}

export interface Order {
  id: string
  webshopOrderId: string
  orderData?: {
    lines?: OrderLine[]
    origin?: string
    consumerDetails?: { deliveryAddress?: OrderAddress; invoiceAddress?: OrderAddress; b2b?: boolean }
  }
  montaOrderData?: {
    montaEorderId?: number | string
    origin?: string
    shipperDescription?: string | null
    shipperCode?: string | null
    trackAndTraceCode?: string | null
    trackAndTraceLink?: string | null
    deliveryStatusDescription?: string | null
    estimatedDeliveryFrom?: string | null
    estimatedDeliveryTo?: string | null
    shipped?: string | null
    consumerDetails?: { deliveryAddress?: OrderAddress; invoiceAddress?: OrderAddress }
  }
  /**
   * Serials shipped, as an array of maps keyed by product SKU, e.g.
   * [{ GREENCHOICEFLYER: [], GREENCHOICESPARKYV3: ["v3-2023469"] }].
   * Only serialized products (Sparkies) carry serials — accessories ship with
   * empty arrays. The serial value is the Sparky box code (matches `boxCode`
   * on a group address in Ampere). Only `fulfilled` orders carry serials.
   */
  serials?: Array<Record<string, string[]>>
  status: string
  montaOrderId?: string | null
  lastSyncedAt?: string | null
  fulfilledAt?: string | null
  createdAt: string
  updatedAt?: string | null
}

export interface OrdersResponse {
  data: Order[]
  meta: { page: number; limit: number; total: number; totalPages: number }
}

// --- Endpoints -----------------------------------------------------------
export async function orderLogin(email: string, password: string): Promise<OrderLoginResponse> {
  const { data } = await ORDER_AXIOS.post<OrderLoginResponse>('/api/v1/auth/login', { email, password })
  return data
}

export async function getOrders(page = 1, limit = 20, signal?: AbortSignal): Promise<OrdersResponse> {
  const { data } = await ORDER_AXIOS.get<OrdersResponse>('/api/v1/orders', { params: { page, limit }, signal })
  return data
}

/**
 * Loads every order by paging through the list endpoint, so analytics and the
 * activation cross-check run over the full set (the list itself is then paged
 * client-side). Remaining pages are fetched with bounded concurrency so the
 * backend is not hit with one request per page at once.
 */
export async function getAllOrders(signal?: AbortSignal): Promise<{ orders: Order[]; total: number }> {
  const PAGE = 100
  const PAGE_CONCURRENCY = 4
  const first = await getOrders(1, PAGE, signal)
  const total = first.meta?.total ?? first.data?.length ?? 0
  const reportedPages = first.meta?.totalPages ?? 1
  const pages = Math.max(reportedPages, Math.ceil(total / PAGE) || 1)
  const rest = await mapWithConcurrency(
    Array.from({ length: Math.max(0, pages - 1) }, (_, i) => i + 2),
    PAGE_CONCURRENCY,
    (page) => getOrders(page, PAGE, signal),
    { signal },
  )
  return {
    orders: [first, ...rest].flatMap((r) => r.data ?? []),
    total,
  }
}

/** Flatten an order's serials (array of SKU→serials maps) to { product, serial }. */
export function orderSerials(order: Order): Array<{ product: string; serial: string }> {
  const out: Array<{ product: string; serial: string }> = []
  for (const entry of order.serials ?? []) {
    for (const [product, serials] of Object.entries(entry ?? {})) {
      for (const serial of serials ?? []) out.push({ product, serial })
    }
  }
  return out
}

/** The delivery address of an order (Monta first, then the webshop order). */
export function orderAddress(order: Order): OrderAddress | undefined {
  return (
    order.montaOrderData?.consumerDetails?.deliveryAddress ??
    order.orderData?.consumerDetails?.deliveryAddress
  )
}

/** Customer name from the delivery address, when known. */
export function orderCustomerName(order: Order): string {
  const a = orderAddress(order)
  return [a?.firstName, a?.lastName].filter(Boolean).join(' ')
}

/** Single-line delivery address, e.g. "Grebbeberglaan 14, 5628GJ Eindhoven". */
export function orderAddressLine(order: Order): string {
  const a = orderAddress(order)
  if (!a) return ''
  const street = [a.street, a.houseNumber, a.houseNumberAddition].filter(Boolean).join(' ')
  const city = [a.postalCode, a.city].filter(Boolean).join(' ')
  return [street, city].filter(Boolean).join(', ')
}

/** Lowercased haystack for free-text search (name, address, serials, ids). */
export function orderSearchText(order: Order): string {
  const a = orderAddress(order)
  const parts = [
    order.webshopOrderId,
    order.montaOrderId,
    order.id,
    order.status,
    a?.firstName,
    a?.lastName,
    a?.street,
    a?.houseNumber,
    a?.houseNumberAddition,
    a?.postalCode,
    a?.city,
    a?.countryCode,
    a?.emailAddress,
    ...orderSerials(order).flatMap(({ product, serial }) => [product, serial]),
  ]
  return parts.filter(Boolean).join(' ').toLowerCase()
}

// --- Create / resend ------------------------------------------------------
/**
 * Body of `POST /api/v1/orders` (CreateOrderDto). The Order API validates with
 * `forbidNonWhitelisted`, so only these fields may be sent: any extra key
 * (e.g. Monta's `isFlyer` on a line) rejects the whole request.
 */
export interface CreateOrderAddress {
  firstName: string
  lastName: string
  street: string
  houseNumber: string
  houseNumberAddition?: string
  postalCode: string
  city: string
  countryCode: string
  emailAddress: string
}

export interface CreateOrderPayload {
  webshopOrderId: string
  origin: string
  consumerDetails: {
    deliveryAddress: CreateOrderAddress
    invoiceAddress: CreateOrderAddress
    b2b: boolean
  }
  lines: Array<{ sku: string; orderedQuantity: number }>
}

export interface CreateOrderResponse {
  success: boolean
  message: string
  localOrderId: string
  montaOrderId: string
  webshopOrderId?: string
}

/** Creates a new order in Monta (ships for real) and stores it in the Order API. */
export async function createOrder(payload: CreateOrderPayload): Promise<CreateOrderResponse> {
  const { data } = await ORDER_AXIOS.post<CreateOrderResponse>('/api/v1/orders', payload)
  return data
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim())

/** Copy only the whitelisted address fields, as trimmed strings. */
export function toCreateOrderAddress(a?: Partial<OrderAddress> | null): CreateOrderAddress {
  const out: CreateOrderAddress = {
    firstName: str(a?.firstName),
    lastName: str(a?.lastName),
    street: str(a?.street),
    houseNumber: str(a?.houseNumber),
    postalCode: str(a?.postalCode),
    city: str(a?.city),
    countryCode: str(a?.countryCode).toUpperCase(),
    emailAddress: str(a?.emailAddress),
  }
  const addition = str(a?.houseNumberAddition)
  if (addition) out.houseNumberAddition = addition
  return out
}

/**
 * A fresh, unused webshop order ID for a resend of `base`: `<base>-R1`,
 * `<base>-R2`, … skipping any already taken. An existing `-R<n>` suffix is
 * stripped first so resending a resend continues the sequence.
 */
export function nextResendWebshopOrderId(base: string, taken: Set<string>): string {
  const root = base.replace(/-R\d+$/, '')
  for (let n = 1; ; n++) {
    const id = `${root}-R${n}`
    if (!taken.has(id)) return id
  }
}

/**
 * Builds a create-order payload that re-ships `order` to the same customer,
 * taken from the stored webshop payload (`orderData`) and falling back to the
 * Monta snapshot (orders discovered on or imported from Monta have no
 * `orderData`). Lines fall back to one per shipped serial product.
 */
export function buildResendPayload(order: Order, webshopOrderId: string): CreateOrderPayload {
  const od = order.orderData
  const md = order.montaOrderData as
    | (Order['montaOrderData'] & {
        lines?: OrderLine[]
        consumerDetails?: { deliveryAddress?: OrderAddress; invoiceAddress?: OrderAddress; b2b?: boolean }
      })
    | undefined
  const delivery = od?.consumerDetails?.deliveryAddress ?? md?.consumerDetails?.deliveryAddress
  const invoice = od?.consumerDetails?.invoiceAddress ?? md?.consumerDetails?.invoiceAddress ?? delivery

  let lines = (od?.lines?.length ? od.lines : md?.lines ?? [])
    .filter((l) => str(l?.sku))
    .map((l) => ({ sku: str(l.sku), orderedQuantity: Math.max(1, Number(l.orderedQuantity) || 1) }))
  if (lines.length === 0) {
    const counts = new Map<string, number>()
    for (const { product } of orderSerials(order)) counts.set(product, (counts.get(product) ?? 0) + 1)
    lines = [...counts].map(([sku, orderedQuantity]) => ({ sku, orderedQuantity }))
  }

  return {
    webshopOrderId,
    origin: str(od?.origin) || str(md?.origin) || 'api',
    consumerDetails: {
      deliveryAddress: toCreateOrderAddress(delivery),
      invoiceAddress: toCreateOrderAddress(invoice),
      b2b: Boolean(od?.consumerDetails?.b2b ?? md?.consumerDetails?.b2b ?? false),
    },
    lines,
  }
}

/**
 * A fresh webshop order ID for a manually created order:
 * `MANUAL-<yyyymmdd>-1`, `-2`, … skipping any already taken.
 */
export function nextManualWebshopOrderId(taken: Set<string>, now = new Date()): string {
  const day = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`
  for (let n = 1; ; n++) {
    const id = `MANUAL-${day}-${n}`
    if (!taken.has(id)) return id
  }
}

/** An empty create-order payload, with one line for `sku` (if given). */
export function buildNewOrderPayload(webshopOrderId: string, sku = ''): CreateOrderPayload {
  const empty = toCreateOrderAddress(null)
  return {
    webshopOrderId,
    origin: 'api',
    consumerDetails: { deliveryAddress: { ...empty, countryCode: 'NL' }, invoiceAddress: { ...empty, countryCode: 'NL' }, b2b: false },
    lines: [{ sku, orderedQuantity: 1 }],
  }
}

/** SKUs seen on existing orders, most used first, for suggestions in the order form. */
export function knownSkus(orders: Order[]): string[] {
  const counts = new Map<string, number>()
  for (const o of orders) {
    const md = o.montaOrderData as { lines?: OrderLine[] } | undefined
    const lines = o.orderData?.lines?.length ? o.orderData.lines : (md?.lines ?? [])
    for (const l of lines) {
      const sku = str(l?.sku)
      if (sku) counts.set(sku, (counts.get(sku) ?? 0) + 1)
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1]).map(([sku]) => sku)
}
