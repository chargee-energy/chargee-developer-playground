import { useTranslation } from 'react-i18next'
import { Menu, MenuButton, MenuItem, MenuItems } from '@headlessui/react'
import {
  ArrowRightOnRectangleIcon,
  CheckIcon,
  ChevronDownIcon,
  PlusIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline'
import { cn } from '@/utils/cn'
import type { OrderUser } from '@/api/orderClient'
import {
  orderAccountLabel,
  orderAccountName,
  parseMontaShop,
  useOrderAuthStore,
  type OrderAccount,
} from '@/store/orderAuth'
import { useExpiryLabel } from './useExpiryLabel'

// A fixed colour per account, so a switch is noticeable at a glance.
const ACCOUNT_COLORS = ['bg-dark-purple', 'bg-orange', 'bg-green', 'bg-blue', 'bg-dark-blue', 'bg-medium-purple']

function accountColor(id: string) {
  let h = 0
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0
  return ACCOUNT_COLORS[Math.abs(h) % ACCOUNT_COLORS.length]
}

export function AccountAvatar({ user, className }: { user: OrderUser; className?: string }) {
  // Brand accounts get the brand's first two letters, people their initials.
  const initials = parseMontaShop(user.montaApiUsername)
    ? orderAccountLabel(user).slice(0, 2)
    : orderAccountName(user)
        .split(' ')
        .map((w) => w[0])
        .join('')
        .slice(0, 2)
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-bold uppercase text-white',
        accountColor(user.id),
        className,
      )}
    >
      {initials}
    </span>
  )
}

/** The account's brand (or name), tagged "API" and "via Chargee" where they apply. */
export function AccountTitle({ user, className }: { user: OrderUser; className?: string }) {
  const { t } = useTranslation()
  const shop = parseMontaShop(user.montaApiUsername)
  return (
    <span className={cn('flex min-w-0 items-center gap-1.5', className)}>
      <span className="truncate font-bold text-dark-blue">{orderAccountLabel(user)}</span>
      {shop?.api && (
        <span className="shrink-0 rounded bg-light-purple-3 px-1 text-[10px] font-bold leading-4 text-dark-purple">API</span>
      )}
      {shop?.via && (
        <span className="shrink-0 text-xs text-text-gray">{t('orders.shopVia', { owner: shop.via })}</span>
      )}
    </span>
  )
}

/** A saved account in a list: brand, then the person and the raw Monta username. */
export function AccountSummary({ account, warn }: { account: OrderAccount; warn?: string }) {
  const { user } = account
  const shop = parseMontaShop(user.montaApiUsername)
  return (
    <span className="min-w-0 flex-1">
      <AccountTitle user={user} className="text-13" />
      {shop && <span className="block truncate text-xs text-dark-blue">{orderAccountName(user)}</span>}
      <span className="block break-all font-mono text-[11px] leading-4 text-text-gray">
        {user.montaApiUsername ?? user.email}
      </span>
      {warn && <span className="block text-xs text-orange">{warn}</span>}
    </span>
  )
}

interface Props {
  active: OrderAccount
  /** Admin/Support: keep several accounts and switch between them. */
  multi: boolean
  onAdd: () => void
}

/**
 * The header's account control: shows who is connected (name, email, Monta
 * shop, session expiry) and, for Admin/Support, switches between saved accounts.
 */
export function OrderAccountMenu({ active, multi, onAdd }: Props) {
  const { t } = useTranslation()
  const { accounts, switchTo, remove } = useOrderAuthStore()
  const expiry = useExpiryLabel(active)
  const others = multi ? accounts.filter((a) => a.user.id !== active.user.id) : []

  return (
    <Menu>
      <MenuButton className="flex max-w-xs items-center gap-3 rounded-2xl border border-beige-2 bg-white py-2 pl-2 pr-3 text-left hover:border-dark-purple focus:outline-none focus-visible:ring-2 focus-visible:ring-dark-purple">
        <AccountAvatar user={active.user} />
        <span className="min-w-0">
          <AccountTitle user={active.user} className="text-sm" />
          <span className="block truncate text-xs text-text-gray">{orderAccountName(active.user)}</span>
        </span>
        <ChevronDownIcon className="size-4 shrink-0 text-text-gray" />
      </MenuButton>

      <MenuItems
        anchor="bottom end"
        className="z-50 mt-2 w-96 rounded-2xl border border-beige-2 bg-white p-2 shadow-lg focus:outline-none"
      >
        <div className="px-3 py-2">
          <div className="text-xs font-bold uppercase tracking-wider text-text-gray">{t('orders.connectedAsLabel')}</div>
          <div className="mt-2 flex items-start gap-3">
            <AccountAvatar user={active.user} />
            <dl className="min-w-0 flex-1 text-13">
              <dt className="sr-only">{t('auth.email')}</dt>
              <dd>
                <AccountTitle user={active.user} />
              </dd>
              <dd className="truncate text-dark-blue">{orderAccountName(active.user)}</dd>
              <dd className="truncate text-text-gray">{active.user.email}</dd>
              {active.user.montaApiUsername && (
                <dd className="break-all text-text-gray">
                  {t('orders.montaShop', { shop: active.user.montaApiUsername })}
                </dd>
              )}
              {expiry.label && (
                <dd className={cn('mt-1 text-xs', expiry.warn ? 'font-bold text-orange' : 'text-text-gray')}>
                  {expiry.label}
                </dd>
              )}
            </dl>
          </div>
        </div>

        {multi && (
          <>
            <div className="my-1 border-t border-beige-2" />
            <div className="px-3 pb-1 pt-2 text-xs font-bold uppercase tracking-wider text-text-gray">
              {t('orders.switchAccount')}
            </div>
            <div className="flex items-start gap-3 rounded-xl px-3 py-2">
              <AccountAvatar user={active.user} className="mt-0.5 size-6 text-[10px]" />
              <AccountSummary account={active} />
              <CheckIcon className="mt-0.5 size-4 shrink-0 text-dark-purple" />
            </div>
            {others.map((a) => (
              <OtherAccountItem key={a.user.id} account={a} onSwitch={() => switchTo(a.user.id)} onRemove={() => remove(a.user.id)} />
            ))}
            <MenuItem>
              <button
                onClick={onAdd}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-13 text-dark-blue data-[focus]:bg-beige"
              >
                <PlusIcon className="size-4" />
                {t('orders.addAccount')}
              </button>
            </MenuItem>
          </>
        )}

        <div className="my-1 border-t border-beige-2" />
        <MenuItem>
          <button
            onClick={() => remove(active.user.id)}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-13 text-dark-blue data-[focus]:bg-beige"
          >
            <ArrowRightOnRectangleIcon className="size-4" />
            {multi ? t('orders.disconnectAccount') : t('orders.disconnect')}
          </button>
        </MenuItem>
      </MenuItems>
    </Menu>
  )
}

function OtherAccountItem({
  account,
  onSwitch,
  onRemove,
}: {
  account: OrderAccount
  onSwitch: () => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  const expiry = useExpiryLabel(account)
  return (
    <div className="group flex items-center rounded-xl data-[focus]:bg-beige has-[:focus-visible]:bg-beige hover:bg-beige">
      <MenuItem>
        <button onClick={onSwitch} className="flex min-w-0 flex-1 items-start gap-3 px-3 py-2 text-left">
          <AccountAvatar user={account.user} className="mt-0.5 size-6 text-[10px]" />
          <AccountSummary account={account} warn={expiry.warn ? expiry.label : undefined} />
        </button>
      </MenuItem>
      <button
        onClick={onRemove}
        title={t('orders.forgetAccount')}
        aria-label={t('orders.forgetAccount')}
        className="mr-2 rounded-lg p-1 text-text-gray opacity-0 hover:bg-white hover:text-red focus-visible:opacity-100 group-hover:opacity-100"
      >
        <XMarkIcon className="size-4" />
      </button>
    </div>
  )
}
