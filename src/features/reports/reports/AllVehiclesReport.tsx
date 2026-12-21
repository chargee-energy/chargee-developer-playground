import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { type Column } from '@/components/common/DataTable'
import { useContextStore } from '@/store/context'
import { cn } from '@/utils/cn'
import { ReportRunner } from '../ReportRunner'
import { pct, type ReportMetric } from '../reportMetrics'
import { useAllVehiclesReport, type VehicleReportRow } from '../useAllVehiclesReport'
import type { FreshnessStatus } from '../reportFreshness'
import { ReportFilterBar } from '../ReportFilterBar'
import { useReportFilters, type ReportFilterConfig } from '../reportFilters'
import { ConnectionBadge } from '../ConnectionBadge'
import { CONNECTION_SOURCES } from '../reportConnection'

const VEHICLE_FILTERS: ReportFilterConfig<VehicleReportRow, keyof VehicleReportRow & string> = {
  search: (r) => [r.addressUuid, r.sparkySerial, r.flintSerial, r.brand, r.model, r.identifier, r.vin],
  groups: [
    {
      id: 'connection',
      labelKey: 'connection',
      value: (r) => r.connectionType,
      values: CONNECTION_SOURCES,
      labelPrefix: 'reports.connection',
    },
    {
      id: 'status',
      labelKey: 'status',
      value: (r) => r.status,
      values: ['connected', 'stale', 'disconnected'],
      labelPrefix: 'reports.status',
    },
    {
      id: 'charge',
      labelKey: 'charge',
      value: (r) => (r.isCharging ? 'charging' : r.isPluggedIn ? 'pluggedIn' : 'idle'),
      values: ['charging', 'pluggedIn', 'idle'],
      labelPrefix: 'reports.chargeState',
    },
  ],
  sortOptions: [
    { key: 'lastSeen', labelKey: 'lastSeen', type: 'time' },
    { key: 'createdAt', labelKey: 'createdAt', type: 'time' },
    { key: 'status', labelKey: 'status' },
    { key: 'batteryLevel', labelKey: 'battery', type: 'number' },
    { key: 'brand', labelKey: 'brand' },
    { key: 'model', labelKey: 'model' },
    { key: 'connectionType', labelKey: 'connection' },
    { key: 'addressUuid', labelKey: 'address' },
  ],
  defaultSort: { key: 'lastSeen', dir: 'desc' },
}

const STATUS_CLS: Record<FreshnessStatus, string> = {
  connected: 'bg-light-green text-green',
  stale: 'bg-orange/10 text-orange',
  disconnected: 'bg-red/10 text-red',
}

function chargeLabel(r: VehicleReportRow, t: (k: string) => string): string {
  if (r.isCharging) return t('reports.chargeState.charging')
  if (r.isPluggedIn) return t('reports.chargeState.pluggedIn')
  return t('reports.chargeState.idle')
}

export function AllVehiclesReport() {
  const { t } = useTranslation()
  const { groupUuid } = useContextStore()
  const { status, progress, rows, totals, generatedAt, error, run, cancel } = useAllVehiclesReport(groupUuid)
  const filters = useReportFilters(rows, VEHICLE_FILTERS)
  const { view } = filters

  const cols: Column<VehicleReportRow>[] = [
    { key: 'addressUuid', header: t('reports.col.address') },
    { key: 'sparkySerial', header: t('reports.col.sparky'), render: (r) => r.sparkySerial ?? '—' },
    { key: 'flintSerial', header: t('reports.col.flint'), render: (r) => r.flintSerial ?? '—' },
    { key: 'brand', header: t('reports.col.brand'), render: (r) => r.brand || '—' },
    { key: 'model', header: t('reports.col.model'), render: (r) => r.model ?? '—' },
    {
      key: 'connectionType',
      header: t('reports.col.connection'),
      render: (r) => <ConnectionBadge source={r.connectionType} />,
    },
    { key: 'batteryLevel', header: t('reports.col.battery'), render: (r) => (r.batteryLevel != null ? `${r.batteryLevel}%` : '—') },
    { key: 'charge', header: t('reports.col.charge'), render: (r) => chargeLabel(r, t) },
    {
      key: 'status',
      header: t('reports.col.status'),
      render: (r) => (
        <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-11 font-bold', STATUS_CLS[r.status])}>
          {t(`reports.status.${r.status}`)}
        </span>
      ),
    },
    {
      key: 'lastSeen',
      header: t('reports.col.lastSeen'),
      render: (r) => (r.lastSeen ? new Date(r.lastSeen).toLocaleString() : '—'),
    },
    {
      key: 'createdAt',
      header: t('reports.col.createdAt'),
      render: (r) => (r.createdAt ? new Date(r.createdAt).toLocaleString() : '—'),
    },
  ]

  const metrics: ReportMetric[] = useMemo(() => {
    const total = view.length
    const connected = view.filter((r) => r.status === 'connected').length
    const stale = view.filter((r) => r.status === 'stale').length
    const disconnected = view.filter((r) => r.status === 'disconnected').length
    const pluggedIn = view.filter((r) => r.isPluggedIn === true).length
    return [
      { label: t('reports.metrics.totalVehicles'), value: total },
      {
        label: t('reports.metrics.addressCoverageVehicles'),
        value: `${pct(totals.addressesWithData, totals.addresses)}%`,
        sub: t('reports.metrics.addressCoverageSub', { covered: totals.addressesWithData, total: totals.addresses }),
      },
      {
        label: t('reports.metrics.connected'),
        value: `${pct(connected, total)}%`,
        sub: t('reports.metrics.ofTotalVehicles', { n: connected }),
      },
      {
        label: t('reports.metrics.stale'),
        value: `${pct(stale, total)}%`,
        sub: t('reports.metrics.ofTotalVehicles', { n: stale }),
      },
      {
        label: t('reports.metrics.disconnected'),
        value: `${pct(disconnected, total)}%`,
        sub: t('reports.metrics.ofTotalVehicles', { n: disconnected }),
      },
      {
        label: t('reports.metrics.pluggedIn'),
        value: `${pct(pluggedIn, total)}%`,
        sub: t('reports.metrics.ofTotalVehicles', { n: pluggedIn }),
      },
    ]
  }, [view, totals, t])

  return (
    <ReportRunner
      title={t('reports.templates.allVehicles.title')}
      description={t('reports.templates.allVehicles.description')}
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
      csvFilename={`all-vehicles-${new Date().toISOString().slice(0, 10)}.csv`}
      emptyMessage={rows.length ? t('reports.filters.noMatches') : t('reports.emptyVehicles')}
      tableToolbar={rows.length > 0 ? <ReportFilterBar filters={filters} /> : undefined}
      canRun={!!groupUuid}
    />
  )
}
