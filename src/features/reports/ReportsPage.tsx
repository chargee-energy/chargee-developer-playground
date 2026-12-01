import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowRightIcon, MapPinIcon, UserGroupIcon } from '@heroicons/react/24/outline'
import { PageHeader } from '@/components/PageHeader'
import { EmptyState } from '@/components/common/EmptyState'
import { useContextStore } from '@/store/context'
import { useCanLookupAddresses } from '@/store/auth'
import { useGroupControllerGetGroupsV2 } from '@/api/generated/groups/groups'
import { reportTemplates, type ReportTemplate } from './reportRegistry'

function TemplateCard({ tpl, onOpen }: { tpl: ReportTemplate; onOpen: () => void }) {
  const { t } = useTranslation()
  const Icon = tpl.icon
  return (
    <button
      onClick={onOpen}
      className="card group flex flex-col gap-3 p-5 text-left transition-colors hover:bg-beige/60"
    >
      <div className="flex size-10 items-center justify-center rounded-full bg-light-purple-3 text-dark-purple">
        <Icon className="size-5" />
      </div>
      <div className="min-w-0">
        <p className="text-base font-bold text-dark-blue">{t(`reports.templates.${tpl.id}.title`)}</p>
        <p className="mt-1 text-13 leading-160 text-text-gray">
          {t(`reports.templates.${tpl.id}.description`)}
        </p>
      </div>
      <span className="mt-auto inline-flex items-center gap-1 text-13 font-semibold text-dark-purple">
        {t('reports.open')}
        <ArrowRightIcon className="size-4 transition-transform group-hover:translate-x-0.5" />
      </span>
    </button>
  )
}

export function ReportsPage() {
  const { t } = useTranslation()
  const { groupUuid, addressUuid } = useContextStore()
  const canLookup = useCanLookupAddresses()
  const [selectedId, setSelectedId] = useState<string | null>(null)

  // Whether the selected group is a curtailment pool (gates pool-only reports):
  // a steerable group, i.e. one flex schedules can be sent for.
  // Uses the same cached groups query as the context bar.
  const groupsQuery = useGroupControllerGetGroupsV2({ limit: 1000 }, { query: { enabled: !!groupUuid } })
  const isCurtailmentPool = !!groupsQuery.data?.results?.find((g) => g.uuid === groupUuid)?.steerable
  // An address looked up without a group has no pool to check against, so
  // pool-only reports stay available and the API decides whether there's data.
  const canSee = (tpl: ReportTemplate) => !tpl.curtailmentPoolOnly || !groupUuid || isCurtailmentPool
  const needsGroup = (tpl: ReportTemplate) => (tpl.scope === 'group' || !!tpl.requiresGroup) && !groupUuid

  if (!groupUuid && !addressUuid) {
    return (
      <div className="space-y-8">
        <PageHeader eyebrow={t('reports.eyebrow')} title={t('reports.title')} hideInspector />
        <EmptyState title={canLookup ? t('reports.selectGroupOrAddress') : t('reports.selectGroupFirst')} />
      </div>
    )
  }

  const selected = reportTemplates.find((r) => r.id === selectedId) ?? null

  if (selected) {
    const Report = selected.Component
    const needsAddress = selected.scope === 'address' && !addressUuid
    const needsPool = !canSee(selected)
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow={t('reports.eyebrow')}
          title={t(`reports.templates.${selected.id}.title`)}
          subtitle={t(`reports.templates.${selected.id}.description`)}
          onBack={() => setSelectedId(null)}
          hideInspector
        />
        {needsGroup(selected) ? (
          <EmptyState title={t('reports.selectGroupFirst')} />
        ) : needsPool ? (
          <EmptyState title={t('reports.curtailmentPoolOnly')} />
        ) : needsAddress ? (
          <EmptyState title={t('reports.selectAddressFirst')} />
        ) : (
          <Report />
        )}
      </div>
    )
  }

  const groupReports = reportTemplates.filter((r) => r.scope === 'group' && canSee(r))
  const addressReports = reportTemplates.filter((r) => r.scope === 'address' && canSee(r))

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t('reports.eyebrow')}
        title={t('reports.title')}
        subtitle={t('reports.subtitle')}
        hideInspector
      />

      {addressReports.length > 0 && (
        <section className="space-y-3">
          <div>
            <h2 className="text-15 font-bold text-dark-blue">{t('reports.sectionIndividual')}</h2>
            {!addressUuid && (
              <p className="mt-1 inline-flex items-center gap-1 text-13 text-text-gray">
                <MapPinIcon className="size-4" />
                {t('reports.selectAddressHint')}
              </p>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {addressReports.map((tpl) => (
              <TemplateCard key={tpl.id} tpl={tpl} onOpen={() => setSelectedId(tpl.id)} />
            ))}
          </div>
        </section>
      )}

      <section className="space-y-3">
        <div>
          <h2 className="text-15 font-bold text-dark-blue">{t('reports.sectionGroup')}</h2>
          {!groupUuid && (
            <p className="mt-1 inline-flex items-center gap-1 text-13 text-text-gray">
              <UserGroupIcon className="size-4" />
              {t('reports.selectGroupHint')}
            </p>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {groupReports.map((tpl) => (
            <TemplateCard key={tpl.id} tpl={tpl} onOpen={() => setSelectedId(tpl.id)} />
          ))}
        </div>
      </section>
    </div>
  )
}
