import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { type Column } from '@/components/common/DataTable'
import { useContextStore } from '@/store/context'
import { ReportRunner } from '../ReportRunner'
import { pct, type ReportMetric } from '../reportMetrics'
import { useAllMetersReport, type MeterReportRow } from '../useAllMetersReport'
import { ReportFilterBar } from '../ReportFilterBar'
import { useReportFilters, type ReportFilterConfig } from '../reportFilters'

const METER_FILTERS: ReportFilterConfig<MeterReportRow, keyof MeterReportRow & string> = {
  search: (r) => [r.addressUuid, r.sparkySerial, r.flintSerial, r.identifier, r.meterNumber, r.eanElectricity, r.eanGas],
  groups: [
    {
      id: 'meterType',
      labelKey: 'meterType',
      value: (r) => r.smartMeterType,
    },
  ],
  sortOptions: [
    { key: 'createdAt', labelKey: 'createdAt', type: 'time' },
    { key: 'smartMeterType', labelKey: 'meterType' },
    { key: 'meterNumber', labelKey: 'meterNumber' },
    { key: 'eanElectricity', labelKey: 'eanElectricity' },
    { key: 'eanGas', labelKey: 'eanGas' },
    { key: 'addressUuid', labelKey: 'address' },
  ],
  defaultSort: { key: 'createdAt', dir: 'desc' },
}

export function AllMetersReport() {
  const { t } = useTranslation()
  const { groupUuid } = useContextStore()
  const { status, progress, rows, totals, generatedAt, error, run, cancel } = useAllMetersReport(groupUuid)
  const filters = useReportFilters(rows, METER_FILTERS)
  const { view } = filters

  const cols: Column<MeterReportRow>[] = [
    { key: 'addressUuid', header: t('reports.col.address') },
    { key: 'sparkySerial', header: t('reports.col.sparky'), render: (r) => r.sparkySerial ?? '—' },
    { key: 'flintSerial', header: t('reports.col.flint'), render: (r) => r.flintSerial ?? '—' },
    { key: 'smartMeterType', header: t('reports.col.meterType'), render: (r) => r.smartMeterType ?? '—' },
    { key: 'meterNumber', header: t('reports.col.meterNumber'), render: (r) => r.meterNumber ?? '—' },
    { key: 'eanElectricity', header: t('reports.col.eanElectricity'), render: (r) => r.eanElectricity ?? '—' },
    { key: 'eanGas', header: t('reports.col.eanGas'), render: (r) => r.eanGas ?? '—' },
    {
      key: 'createdAt',
      header: t('reports.col.createdAt'),
      render: (r) => (r.createdAt ? new Date(r.createdAt).toLocaleString() : '—'),
    },
  ]

  const metrics: ReportMetric[] = useMemo(() => {
    const total = view.length
    const withElectricity = view.filter((r) => !!r.eanElectricity).length
    const withGas = view.filter((r) => !!r.eanGas).length
    return [
      { label: t('reports.metrics.totalMeters'), value: total },
      {
        label: t('reports.metrics.addressCoverageMeters'),
        value: `${pct(totals.addressesWithData, totals.addresses)}%`,
        sub: t('reports.metrics.addressCoverageSub', { covered: totals.addressesWithData, total: totals.addresses }),
      },
      { label: t('reports.metrics.withElectricity'), value: `${pct(withElectricity, total)}%`, sub: `${withElectricity} / ${total}` },
      { label: t('reports.metrics.withGas'), value: `${pct(withGas, total)}%`, sub: `${withGas} / ${total}` },
    ]
  }, [view, totals, t])

  return (
    <ReportRunner
      title={t('reports.templates.allMeters.title')}
      description={t('reports.templates.allMeters.description')}
      status={status}
      progress={progress}
      rows={view}
      generatedAt={generatedAt}
      error={error}
      onRun={run}
      onCancel={cancel}
      columns={cols}
      rowKey={(r, i) => `${r.addressUuid}-${r.identifier}-${i}`}
      metrics={metrics}
      csvFilename={`all-meters-${new Date().toISOString().slice(0, 10)}.csv`}
      emptyMessage={rows.length ? t('reports.filters.noMatches') : t('reports.emptyMeters')}
      tableToolbar={rows.length > 0 ? <ReportFilterBar filters={filters} /> : undefined}
      canRun={!!groupUuid}
    />
  )
}
