import { create } from 'zustand'
import {
  orderLogin,
  orderTokenExpiry,
  setOrderToken,
  onOrderSessionExpired,
  type OrderUser,
} from '@/api/orderClient'
import { onSessionChange } from '@/api/mutator'

// Order fulfillment API accounts — separate from the Ampere session, each with
// its own credentials and token. Every account belongs to one partner and one
// Monta shop. Partners use one account; Admin/Support can keep several and
// switch between them (the page decides who may add more than one).
//
// Only tokens are kept, never passwords. The Order API has no refresh token,
// so an expired account stays listed (by email) and needs its password again.

export interface OrderAccount {
  user: OrderUser
  /** Null once the token expired or was rejected. */
  token: string | null
  /** When the token expires (ms), from its `exp` claim. */
  expiresAt: number | null
}

interface Persisted {
  activeId: string | null
  accounts: OrderAccount[]
}

const STORAGE_KEY = 'pg_order_accounts'
const LEGACY_TOKEN_KEY = 'pg_order_access_token'

function readPersisted(): Persisted & { remember: boolean } {
  for (const [store, remember] of [[sessionStorage, false], [localStorage, true]] as const) {
    const raw = store.getItem(STORAGE_KEY)
    if (!raw) continue
    try {
      const parsed = JSON.parse(raw) as Persisted
      if (Array.isArray(parsed.accounts)) return { ...parsed, remember }
    } catch {
      // fall through to the next store
    }
  }
  return { ...migrateLegacyToken(), remember: true }
}

// Carry over a token saved before accounts existed; its claims name the user.
function migrateLegacyToken(): Persisted {
  const token = sessionStorage.getItem(LEGACY_TOKEN_KEY) ?? localStorage.getItem(LEGACY_TOKEN_KEY)
  sessionStorage.removeItem(LEGACY_TOKEN_KEY)
  localStorage.removeItem(LEGACY_TOKEN_KEY)
  if (!token) return { activeId: null, accounts: [] }
  try {
    const claims = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    const user: OrderUser = { id: String(claims.sub), email: String(claims.email) }
    return { activeId: user.id, accounts: [{ user, token, expiresAt: orderTokenExpiry(token) }] }
  } catch {
    return { activeId: null, accounts: [] }
  }
}

const isLive = (a: OrderAccount | undefined, now = Date.now()) =>
  !!a?.token && (a.expiresAt == null || a.expiresAt > now)

interface OrderAuthState extends Persisted {
  /** Keep accounts in localStorage (survives closing the browser). */
  remember: boolean
  /**
   * Log in. With `keepOthers` (Admin/Support) the account is added to the
   * saved ones; otherwise it replaces them.
   */
  login: (email: string, password: string, opts?: { remember?: boolean; keepOthers?: boolean }) => Promise<void>
  switchTo: (id: string) => void
  /** Forget a saved account (its token is dropped from this browser). */
  remove: (id: string) => void
  removeAll: () => void
}

const initial = readPersisted()

export const useOrderAuthStore = create<OrderAuthState>((set, get) => ({
  activeId: initial.activeId,
  accounts: initial.accounts,
  remember: initial.remember,

  login: async (email, password, { remember = get().remember, keepOthers = false } = {}) => {
    const data = await orderLogin(email, password)
    const account: OrderAccount = {
      user: data.user,
      token: data.accessToken,
      expiresAt: orderTokenExpiry(data.accessToken),
    }
    const others = keepOthers ? get().accounts.filter((a) => a.user.id !== data.user.id) : []
    set({ accounts: [account, ...others], activeId: data.user.id, remember })
  },

  switchTo: (id) => set({ activeId: id }),

  remove: (id) =>
    set((s) => {
      const accounts = s.accounts.filter((a) => a.user.id !== id)
      if (s.activeId !== id) return { accounts }
      return { accounts, activeId: accounts.find((a) => isLive(a))?.user.id ?? null }
    }),

  removeAll: () => set({ accounts: [], activeId: null }),
}))

/** The active account, live or expired. */
export const useActiveOrderAccount = () =>
  useOrderAuthStore((s) => s.accounts.find((a) => a.user.id === s.activeId) ?? null)

/** "Jane Doe" (once when both parts match, e.g. "Essent"), falling back to the email. */
export const orderAccountName = (user: OrderUser) =>
  [...new Set([user.firstName, user.lastName].filter(Boolean))].join(' ') || user.email

export interface MontaShop {
  /** The shop's brand, e.g. "Greenchoice". */
  brand: string
  /** The Monta account the shop runs under, when it is not the brand's own (e.g. "Chargee"). */
  via: string | null
  /** An API shop (username ends in "API"). */
  api: boolean
}

const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase()

/**
 * Reads a Monta username of the form `[owner]dropship[BRAND][API]`, e.g.
 * `greenchoicedropshipGREENCHOICE` or `chargeedropshipEASYENERGYAPI`.
 * Returns null for a username that does not follow it.
 */
export function parseMontaShop(username?: string | null): MontaShop | null {
  const m = username?.match(/^([a-z0-9]+)dropship([A-Z0-9]+?)(API)?$/)
  if (!m) return null
  const [, owner, brand, api] = m
  return {
    brand: titleCase(brand),
    via: owner.toLowerCase() === brand.toLowerCase() ? null : titleCase(owner),
    api: !!api,
  }
}

/** The main label of an account: its shop's brand, else the person's name. */
export const orderAccountLabel = (user: OrderUser) =>
  parseMontaShop(user.montaApiUsername)?.brand ?? orderAccountName(user)

// --- Side effects: token, storage and expiry follow the store -------------
let expiryTimer: ReturnType<typeof setTimeout> | undefined

function expireToken(token: string) {
  useOrderAuthStore.setState((s) => ({
    accounts: s.accounts.map((a) => (a.token === token ? { ...a, token: null } : a)),
  }))
}

function sync(state: OrderAuthState) {
  const active = state.accounts.find((a) => a.user.id === state.activeId)
  setOrderToken(isLive(active) ? active!.token : null)

  const data: Persisted = { activeId: state.activeId, accounts: state.accounts }
  const [store, other] = state.remember ? [localStorage, sessionStorage] : [sessionStorage, localStorage]
  if (state.accounts.length) store.setItem(STORAGE_KEY, JSON.stringify(data))
  else store.removeItem(STORAGE_KEY)
  other.removeItem(STORAGE_KEY)

  // Expire the active account when its token does, instead of waiting for a
  // request to fail. setTimeout caps out at ~24.8 days, far beyond any token.
  clearTimeout(expiryTimer)
  if (active?.token && active.expiresAt != null) {
    const token = active.token
    if (active.expiresAt <= Date.now()) queueMicrotask(() => expireToken(token))
    else expiryTimer = setTimeout(() => expireToken(token), Math.min(active.expiresAt - Date.now(), 2 ** 31 - 1))
  }
}

sync(useOrderAuthStore.getState())
useOrderAuthStore.subscribe(sync)

// A rejected token expires the account it belongs to.
onOrderSessionExpired(expireToken)

// Signing out of Ampere also drops the saved Order API accounts, so they never
// outlive the playground session on a shared machine.
onSessionChange((token) => {
  if (!token) useOrderAuthStore.getState().removeAll()
})
