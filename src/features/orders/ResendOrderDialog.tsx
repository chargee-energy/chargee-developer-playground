import { Fragment, useEffect, useMemo, useState } from 'react'
import { Dialog, Transition } from '@headlessui/react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  CheckCircleIcon,
  ExclamationTriangleIcon,
  PlusIcon,
  TrashIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline'
import { CopyButton } from '@/components/common/CopyButton'
import { JsonViewer } from '@/components/common/JsonViewer'
import { Spinner } from '@/components/common/Spinner'
import {
  buildNewOrderPayload,
  buildResendPayload,
  createOrder,
  nextManualWebshopOrderId,
  nextResendWebshopOrderId,
  type CreateOrderAddress,
  type CreateOrderPayload,
  type Order,
} from '@/api/orderClient'
import { cn } from '@/utils/cn'
import { orderAccountLabel, useActiveOrderAccount } from '@/store/orderAuth'

const ORDER_API_ORIGIN = import.meta.env.VITE_ORDER_API_URL || 'https://order-api.chargee.io'

const ADDRESS_FIELDS: Array<{ key: keyof CreateOrderAddress; optional?: boolean; span?: 2 }> = [
  { key: 'firstName' },
  { key: 'lastName' },
  { key: 'street', span: 2 },
  { key: 'houseNumber' },
  { key: 'houseNumberAddition', optional: true },
  { key: 'postalCode' },
  { key: 'city' },
  { key: 'countryCode' },
  { key: 'emailAddress', span: 2 },
]

const sameAddress = (a: CreateOrderAddress, b: CreateOrderAddress) =>
  ADDRESS_FIELDS.every(({ key }) => (a[key] ?? '') === (b[key] ?? ''))

/** Strip an empty house-number addition (an empty string fails nothing, but keep the body clean). */
function cleanAddress(a: CreateOrderAddress): CreateOrderAddress {
  const { houseNumberAddition, ...rest } = a
  const trimmed = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, String(v ?? '').trim()])) as Omit<
    CreateOrderAddress,
    'houseNumberAddition'
  >
  const addition = houseNumberAddition?.trim()
  return addition ? { ...trimmed, houseNumberAddition: addition } : trimmed
}

function errorMessage(err: any): string {
  const msg = err?.response?.data?.message
  if (Array.isArray(msg)) return msg.join('\n')
  return msg || err?.message || ''
}

interface Props {
  /** The order to copy. */
  order: Order | null
  /** Open with an empty form for a brand-new order instead of a copy. */
  isNew?: boolean
  /** Webshop order IDs already in use, so the suggested ID is unique. */
  takenIds: Set<string>
  /** SKUs from existing orders, most used first, suggested in the line inputs. */
  skus?: string[]
  onClose: () => void
}

type Step = 'edit' | 'confirm' | 'done'

/**
 * Copies an order into an editable create-order payload (or starts from an
 * empty one with `isNew`) and submits it via `POST /api/v1/orders`, which
 * places a new Monta order — i.e. ships a Sparky to that address.
 */
export function ResendOrderDialog({ order, isNew = false, takenIds, skus = [], onClose }: Props) {
  const open = !!order || isNew
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const account = useActiveOrderAccount()
  const [draft, setDraft] = useState<CreateOrderPayload | null>(null)
  const [invoiceSame, setInvoiceSame] = useState(true)
  const [step, setStep] = useState<Step>('edit')

  const mutation = useMutation({
    mutationFn: createOrder,
    onSuccess: () => {
      setStep('done')
      queryClient.invalidateQueries({ queryKey: ['all-orders'] })
    },
  })

  // Seed a fresh draft whenever a (different) order, or a new one, is opened.
  useEffect(() => {
    if (!order && !isNew) return
    const seeded = order
      ? buildResendPayload(order, nextResendWebshopOrderId(order.webshopOrderId || order.id, takenIds))
      : buildNewOrderPayload(nextManualWebshopOrderId(takenIds))
    setDraft(seeded)
    setInvoiceSame(sameAddress(seeded.consumerDetails.deliveryAddress, seeded.consumerDetails.invoiceAddress))
    setStep('edit')
    mutation.reset()
    // takenIds is read once at open; refreshing it mid-edit must not wipe the draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, isNew])

  // What is actually sent: trimmed, invoice mirrored when "same as delivery".
  const payload = useMemo<CreateOrderPayload | null>(() => {
    if (!draft) return null
    const delivery = cleanAddress(draft.consumerDetails.deliveryAddress)
    return {
      webshopOrderId: draft.webshopOrderId.trim(),
      origin: draft.origin.trim(),
      consumerDetails: {
        deliveryAddress: delivery,
        invoiceAddress: invoiceSame ? delivery : cleanAddress(draft.consumerDetails.invoiceAddress),
        b2b: draft.consumerDetails.b2b,
      },
      lines: draft.lines.map((l) => ({ sku: l.sku.trim(), orderedQuantity: l.orderedQuantity })),
    }
  }, [draft, invoiceSame])

  // Client-side checks mirroring the Order API's CreateOrderDto validation.
  const problems = useMemo(() => {
    if (!payload) return []
    const out: string[] = []
    if (!payload.webshopOrderId) out.push(t('orders.resendErrIdRequired'))
    else if (takenIds.has(payload.webshopOrderId)) out.push(t('orders.resendErrIdTaken'))
    if (!payload.origin) out.push(t('orders.resendErrOrigin'))
    const checkAddress = (a: CreateOrderAddress, which: string) => {
      const missing = ADDRESS_FIELDS.filter((f) => !f.optional && !a[f.key]).map((f) => t(`orders.addr_${f.key}`))
      if (missing.length) out.push(t('orders.resendErrAddress', { which, fields: missing.join(', ') }))
      if (a.countryCode && !/^[A-Z]{2}$/.test(a.countryCode)) out.push(t('orders.resendErrCountry', { which }))
      if (a.emailAddress && !/^\S+@\S+\.\S+$/.test(a.emailAddress)) out.push(t('orders.resendErrEmail', { which }))
    }
    checkAddress(payload.consumerDetails.deliveryAddress, t('orders.deliveryAddress'))
    if (!invoiceSame) checkAddress(payload.consumerDetails.invoiceAddress, t('orders.invoiceAddress'))
    if (payload.lines.length === 0) out.push(t('orders.resendErrNoLines'))
    if (payload.lines.some((l) => !l.sku || !Number.isInteger(l.orderedQuantity) || l.orderedQuantity < 1))
      out.push(t('orders.resendErrLine'))
    return out
  }, [payload, invoiceSame, takenIds, t])

  const curl = payload
    ? [
        `curl -X POST '${ORDER_API_ORIGIN}/api/v1/orders'`,
        `  -H 'Authorization: Bearer <YOUR_TOKEN>'`,
        `  -H 'Content-Type: application/json'`,
        `  -d '${JSON.stringify(payload).replace(/'/g, `'\\''`)}'`,
      ].join(' \\\n')
    : ''

  const setAddr = (which: 'deliveryAddress' | 'invoiceAddress', key: keyof CreateOrderAddress, value: string) =>
    setDraft((d) =>
      d && {
        ...d,
        consumerDetails: { ...d.consumerDetails, [which]: { ...d.consumerDetails[which], [key]: value } },
      },
    )
  const setLine = (i: number, patch: Partial<CreateOrderPayload['lines'][number]>) =>
    setDraft((d) => d && { ...d, lines: d.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) })

  const busy = mutation.isPending
  const close = () => {
    if (!busy) onClose()
  }

  const addressGrid = (which: 'deliveryAddress' | 'invoiceAddress') =>
    draft && (
      <div className="grid grid-cols-2 gap-3">
        {ADDRESS_FIELDS.map(({ key, optional, span }) => (
          <div key={key} className={cn(span === 2 && 'col-span-2')}>
            <label className="label" htmlFor={`resend-${which}-${key}`}>
              {t(`orders.addr_${key}`)}
              {optional && <span className="ml-1 font-normal text-text-gray">({t('orders.optional')})</span>}
            </label>
            <input
              id={`resend-${which}-${key}`}
              className="input"
              value={draft.consumerDetails[which][key] ?? ''}
              onChange={(e) =>
                setAddr(which, key, key === 'countryCode' ? e.target.value.toUpperCase() : e.target.value)
              }
              maxLength={key === 'countryCode' ? 2 : undefined}
            />
          </div>
        ))}
      </div>
    )

  const delivery = payload?.consumerDetails.deliveryAddress
  const items = payload?.lines.reduce((n, l) => n + (l.orderedQuantity || 0), 0) ?? 0

  return (
    <Transition.Root show={open} as={Fragment}>
      <Dialog as="div" className="relative z-[60]" onClose={close}>
        <Transition.Child
          as={Fragment}
          enter="ease-out duration-200"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-150"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div className="fixed inset-0 bg-dark-blue/30 backdrop-blur-sm" />
        </Transition.Child>
        <div className="fixed inset-0 overflow-y-auto">
          <div className="flex min-h-full items-start justify-center p-4 sm:items-center">
            <Transition.Child
              as={Fragment}
              enter="ease-out duration-200"
              enterFrom="opacity-0 scale-95"
              enterTo="opacity-100 scale-100"
              leave="ease-in duration-150"
              leaveFrom="opacity-100 scale-100"
              leaveTo="opacity-0 scale-95"
            >
              <Dialog.Panel className="card w-full max-w-2xl p-6">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <Dialog.Title className="text-lg font-bold text-dark-blue">
                      {order ? t('orders.resendTitle') : t('orders.newOrderTitle')}
                    </Dialog.Title>
                    <p className="mt-1 text-13 text-text-gray">
                      {order ? t('orders.resendSubtitle', { id: order.webshopOrderId ?? '' }) : t('orders.newOrderSubtitle')}
                    </p>
                  </div>
                  <button className="btn-ghost" onClick={close} disabled={busy} aria-label={t('common.close')}>
                    <XMarkIcon className="size-5" />
                  </button>
                </div>

                {draft && payload && step === 'edit' && (
                  <div className="mt-5 space-y-6">
                    <p className="flex items-start gap-2 rounded-xl bg-yellow/15 px-3 py-2 text-13 text-dark-blue">
                      <ExclamationTriangleIcon className="mt-0.5 size-4 shrink-0" />
                      {t('orders.resendWarning')}
                    </p>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="label" htmlFor="resend-id">
                          {t('orders.resendNewId')}
                        </label>
                        <input
                          id="resend-id"
                          className="input font-mono"
                          value={draft.webshopOrderId}
                          onChange={(e) => setDraft({ ...draft, webshopOrderId: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="label" htmlFor="resend-origin">
                          {t('orders.origin')}
                        </label>
                        <input
                          id="resend-origin"
                          className="input"
                          value={draft.origin}
                          onChange={(e) => setDraft({ ...draft, origin: e.target.value })}
                        />
                      </div>
                    </div>

                    <section>
                      <div className="mb-2 flex items-center justify-between">
                        <h3 className="text-13 font-bold text-dark-blue">{t('orders.lines')}</h3>
                        <button
                          type="button"
                          className="btn-ghost text-12 text-dark-purple"
                          onClick={() => setDraft({ ...draft, lines: [...draft.lines, { sku: '', orderedQuantity: 1 }] })}
                        >
                          <PlusIcon className="size-4" />
                          {t('orders.resendAddLine')}
                        </button>
                      </div>
                      <ul className="space-y-2">
                        {draft.lines.map((l, i) => (
                          <li key={i} className="flex items-center gap-2">
                            <input
                              className="input flex-1 font-mono"
                              placeholder="SKU"
                              aria-label="SKU"
                              list="resend-known-skus"
                              value={l.sku}
                              onChange={(e) => setLine(i, { sku: e.target.value })}
                            />
                            <input
                              type="number"
                              min={1}
                              step={1}
                              className="input w-24"
                              aria-label={t('orders.resendQty')}
                              value={Number.isFinite(l.orderedQuantity) ? l.orderedQuantity : ''}
                              onChange={(e) => setLine(i, { orderedQuantity: e.target.valueAsNumber })}
                            />
                            <button
                              type="button"
                              className="btn-ghost text-text-gray hover:text-red"
                              onClick={() => setDraft({ ...draft, lines: draft.lines.filter((_, j) => j !== i) })}
                              aria-label={t('common.delete')}
                            >
                              <TrashIcon className="size-4" />
                            </button>
                          </li>
                        ))}
                      </ul>
                      <datalist id="resend-known-skus">
                        {skus.map((sku) => (
                          <option key={sku} value={sku} />
                        ))}
                      </datalist>
                    </section>

                    <section>
                      <h3 className="mb-2 text-13 font-bold text-dark-blue">{t('orders.deliveryAddress')}</h3>
                      {addressGrid('deliveryAddress')}
                    </section>

                    <section className="space-y-3">
                      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                        <label className="flex cursor-pointer items-center gap-2 text-13 text-dark-blue">
                          <input
                            type="checkbox"
                            checked={invoiceSame}
                            onChange={(e) => setInvoiceSame(e.target.checked)}
                            className="size-4 rounded border-beige-2 text-dark-purple focus:ring-dark-purple"
                          />
                          {t('orders.resendInvoiceSame')}
                        </label>
                        <label className="flex cursor-pointer items-center gap-2 text-13 text-dark-blue">
                          <input
                            type="checkbox"
                            checked={draft.consumerDetails.b2b}
                            onChange={(e) =>
                              setDraft({ ...draft, consumerDetails: { ...draft.consumerDetails, b2b: e.target.checked } })
                            }
                            className="size-4 rounded border-beige-2 text-dark-purple focus:ring-dark-purple"
                          />
                          B2B
                        </label>
                      </div>
                      {!invoiceSame && (
                        <div>
                          <h3 className="mb-2 text-13 font-bold text-dark-blue">{t('orders.invoiceAddress')}</h3>
                          {addressGrid('invoiceAddress')}
                        </div>
                      )}
                    </section>

                    <details className="rounded-xl border border-beige-2 p-3">
                      <summary className="cursor-pointer text-13 font-bold text-dark-blue">
                        {t('orders.resendPayload')}
                      </summary>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <CopyButton text={JSON.stringify(payload, null, 2)} label={t('common.copyJson')} />
                        <CopyButton text={curl} label={t('common.copyCurl')} />
                      </div>
                      <div className="mt-2">
                        <JsonViewer data={payload} />
                      </div>
                    </details>

                    {problems.length > 0 && (
                      <ul className="list-inside list-disc rounded-xl bg-red/10 px-3 py-2 text-13 text-red">
                        {problems.map((p) => (
                          <li key={p}>{p}</li>
                        ))}
                      </ul>
                    )}

                    <div className="flex justify-end gap-3">
                      <button className="btn-secondary" onClick={close}>
                        {t('common.cancel')}
                      </button>
                      <button className="btn-primary" disabled={problems.length > 0} onClick={() => setStep('confirm')}>
                        {t('orders.resendReview')}
                      </button>
                    </div>
                  </div>
                )}

                {payload && step === 'confirm' && (
                  <div className="mt-5 space-y-5">
                    <div className="flex items-start gap-4">
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-red/10">
                        <ExclamationTriangleIcon className="size-5 text-red" />
                      </span>
                      <div className="min-w-0 text-13 text-dark-blue">
                        <p className="font-semibold">
                          {t('orders.resendConfirm', {
                            count: items,
                            name: [delivery?.firstName, delivery?.lastName].filter(Boolean).join(' '),
                          })}
                        </p>
                        <p className="mt-1 text-text-gray">
                          {[delivery?.street, delivery?.houseNumber, delivery?.houseNumberAddition].filter(Boolean).join(' ')},{' '}
                          {[delivery?.postalCode, delivery?.city, delivery?.countryCode].filter(Boolean).join(' ')}
                        </p>
                        <ul className="mt-2 font-mono text-12">
                          {payload.lines.map((l, i) => (
                            <li key={i}>
                              {l.orderedQuantity} × {l.sku}
                            </li>
                          ))}
                        </ul>
                        {account && (
                          <p className="mt-3 rounded-lg bg-beige px-2 py-1 text-12">
                            {t('orders.placedVia', {
                              account: orderAccountLabel(account.user),
                              shop: account.user.montaApiUsername ?? account.user.email,
                            })}
                          </p>
                        )}
                        <p className="mt-2 text-text-gray">
                          {t('orders.resendNewId')}: <code className="font-mono">{payload.webshopOrderId}</code>
                        </p>
                      </div>
                    </div>
                    {mutation.isError && (
                      <p className="whitespace-pre-line rounded-xl bg-red/10 px-3 py-2 text-13 text-red">
                        {errorMessage(mutation.error) || t('orders.resendFailed')}
                      </p>
                    )}
                    <div className="flex justify-end gap-3">
                      <button className="btn-secondary" onClick={() => setStep('edit')} disabled={busy}>
                        {t('common.back')}
                      </button>
                      <button
                        className="btn-primary"
                        style={{ backgroundColor: '#FF1F00' }}
                        disabled={busy}
                        onClick={() => mutation.mutate(payload)}
                      >
                        {busy && <Spinner className="size-4 border-beige border-t-white" />}
                        {busy ? t('orders.resendSending') : t('orders.resendSend')}
                      </button>
                    </div>
                  </div>
                )}

                {step === 'done' && mutation.data && (
                  <div className="mt-5 space-y-4">
                    <p className="flex items-start gap-2 rounded-xl bg-light-green px-3 py-2 text-13 text-green">
                      <CheckCircleIcon className="mt-0.5 size-4 shrink-0" />
                      {mutation.data.message || t('orders.resendDone')}
                    </p>
                    <dl className="grid grid-cols-2 gap-3 text-13">
                      <div>
                        <dt className="text-11 font-bold uppercase tracking-wide text-text-gray">{t('orders.resendNewId')}</dt>
                        <dd className="font-mono text-dark-blue">{mutation.data.webshopOrderId ?? payload?.webshopOrderId}</dd>
                      </div>
                      <div>
                        <dt className="text-11 font-bold uppercase tracking-wide text-text-gray">{t('orders.montaOrder')}</dt>
                        <dd className="font-mono text-dark-blue">{mutation.data.montaOrderId}</dd>
                      </div>
                    </dl>
                    <div className="flex justify-end">
                      <button className="btn-primary" onClick={onClose}>
                        {t('common.close')}
                      </button>
                    </div>
                  </div>
                )}
              </Dialog.Panel>
            </Transition.Child>
          </div>
        </div>
      </Dialog>
    </Transition.Root>
  )
}
