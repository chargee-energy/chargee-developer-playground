import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useTranslation } from 'react-i18next'
import { XMarkIcon } from '@heroicons/react/24/outline'
import { Spinner } from '@/components/common/Spinner'
import { cn } from '@/utils/cn'
import { orderAccountName, useOrderAuthStore, type OrderAccount } from '@/store/orderAuth'
import { AccountAvatar } from './OrderAccountMenu'
import { useExpiryLabel } from './useExpiryLabel'

const schema = z.object({ email: z.string().email(), password: z.string().min(1) })
type FormValues = z.infer<typeof schema>

interface Props {
  /** The active account when its session expired: reconnect it. */
  expired: OrderAccount | null
  /** Admin/Support: keep other accounts and offer them to switch to. */
  multi: boolean
  /** Set while adding an account next to a live one: go back to it. */
  onCancel?: () => void
  onConnected?: () => void
}

export function OrderConnectForm({ expired, multi, onCancel, onConnected }: Props) {
  const { t } = useTranslation()
  const { accounts, activeId, remember: savedRemember, login, switchTo, remove } = useOrderAuthStore()
  const [serverError, setServerError] = useState('')
  const [remember, setRemember] = useState(savedRemember)
  const {
    register,
    handleSubmit,
    setValue,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { email: expired?.user.email ?? '' } })

  // Reconnecting only needs the password (the browser can fill it in).
  useEffect(() => {
    setValue('email', expired?.user.email ?? '')
    setFocus(expired ? 'password' : 'email')
  }, [expired, setValue, setFocus])

  const onConnect = async (values: FormValues) => {
    setServerError('')
    try {
      await login(values.email, values.password, { remember, keepOthers: multi })
      onConnected?.()
    } catch (err: any) {
      setServerError(err?.response?.data?.message || t('orders.connectError'))
    }
  }

  const saved = multi ? accounts.filter((a) => a.user.id !== activeId || !expired) : []

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,28rem)_minmax(0,22rem)]">
      <div className="card p-6">
        {expired ? (
          <>
            <h2 className="text-lg font-bold text-dark-blue">{t('orders.reconnectTitle')}</h2>
            <div className="mt-3 flex items-center gap-3 rounded-xl bg-yellow/15 px-3 py-2">
              <AccountAvatar user={expired.user} />
              <div className="min-w-0 text-13">
                <div className="truncate font-bold text-dark-blue">{orderAccountName(expired.user)}</div>
                <div className="truncate text-dark-blue">
                  {expired.user.montaApiUsername
                    ? t('orders.montaShop', { shop: expired.user.montaApiUsername })
                    : expired.user.email}
                </div>
              </div>
            </div>
            <p className="mt-3 text-13 leading-160 text-text-gray">{t('orders.sessionExpiredBody')}</p>
          </>
        ) : (
          <>
            <h2 className="text-lg font-bold text-dark-blue">
              {onCancel ? t('orders.addAccountTitle') : t('orders.connectTitle')}
            </h2>
            <p className="mt-2 text-13 leading-160 text-text-gray">{t('orders.connectBody')}</p>
          </>
        )}
        <form onSubmit={handleSubmit(onConnect)} className="mt-5 space-y-4">
          <div className={cn(expired && 'sr-only')}>
            <label className="label" htmlFor="order-email">
              {t('auth.email')}
            </label>
            <input id="order-email" type="email" autoComplete="username" className="input" {...register('email')} />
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
          <div className="flex gap-2">
            {onCancel && (
              <button type="button" className="btn-secondary" onClick={onCancel}>
                {t('common.cancel')}
              </button>
            )}
            <button type="submit" className="btn-primary flex-1" disabled={isSubmitting}>
              {isSubmitting && <Spinner className="size-4 border-beige border-t-white" />}
              {isSubmitting ? t('orders.connecting') : expired ? t('orders.reconnect') : t('orders.connect')}
            </button>
          </div>
        </form>
      </div>

      {saved.length > 0 && (
        <div className="card self-start p-4">
          <div className="px-2 pb-2 text-xs font-bold uppercase tracking-wider text-text-gray">
            {t('orders.savedAccounts')}
          </div>
          {saved.map((a) => (
            <SavedAccountRow
              key={a.user.id}
              account={a}
              onSwitch={() => {
                switchTo(a.user.id)
                onConnected?.()
              }}
              onRemove={() => remove(a.user.id)}
            />
          ))}
          <p className="px-2 pt-2 text-xs leading-160 text-text-gray">{t('orders.savedAccountsHint')}</p>
        </div>
      )}
    </div>
  )
}

function SavedAccountRow({ account, onSwitch, onRemove }: { account: OrderAccount; onSwitch: () => void; onRemove: () => void }) {
  const { t } = useTranslation()
  const expiry = useExpiryLabel(account)
  return (
    <div className="flex items-center rounded-xl hover:bg-beige">
      <button onClick={onSwitch} className="flex min-w-0 flex-1 items-center gap-3 px-2 py-2 text-left text-13">
        <AccountAvatar user={account.user} className="size-7" />
        <span className="min-w-0">
          <span className="block truncate font-bold text-dark-blue">{orderAccountName(account.user)}</span>
          <span className="block truncate text-xs text-text-gray">
            {account.user.montaApiUsername ?? account.user.email}
          </span>
          {expiry.label && (
            <span className={cn('block text-xs', expiry.warn ? 'text-orange' : 'text-text-gray')}>{expiry.label}</span>
          )}
        </span>
      </button>
      <button
        onClick={onRemove}
        title={t('orders.forgetAccount')}
        aria-label={t('orders.forgetAccount')}
        className="mr-2 rounded-lg p-1 text-text-gray hover:bg-white hover:text-red"
      >
        <XMarkIcon className="size-4" />
      </button>
    </div>
  )
}
