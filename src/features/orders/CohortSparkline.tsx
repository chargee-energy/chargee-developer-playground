import { useTranslation } from 'react-i18next'
import { format } from 'date-fns'
import { Line, LineChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts'
import type { RollingTrend } from './orderCohorts'

const BRAND = '#6245DE'

/**
 * Tiny line of the rolling 4-week activation rate, sized for the collapsed
 * cohorts header. One series, so no legend; hover shows the week and value.
 */
export function CohortSparkline({ trend }: { trend: RollingTrend }) {
  const { t } = useTranslation()
  const data = trend.points.map((p) => ({ ...p, pct: Math.round(p.rate * 1000) / 10 }))
  const last = data.length - 1
  return (
    <div className="h-7 w-28 shrink-0" aria-hidden>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 4, right: 4, bottom: 4, left: 4 }}>
          <YAxis hide domain={['dataMin - 3', 'dataMax + 3']} />
          <Tooltip
            cursor={{ stroke: '#9C87F8' }}
            wrapperStyle={{ zIndex: 20 }}
            contentStyle={{ borderRadius: 12, border: '1px solid #D5D3CE', fontSize: 12, padding: '4px 8px' }}
            labelFormatter={(_, payload) => {
              const p = payload?.[0]?.payload as (typeof data)[number] | undefined
              return p ? `${t('orders.cohortsWeekShort', { week: p.isoWeek })} · ${format(p.start, 'd MMM')}` : ''
            }}
            formatter={(value: number) => [`${value}%`, t('orders.cohortsRolling')]}
          />
          <Line
            type="monotone"
            dataKey="pct"
            stroke={BRAND}
            strokeWidth={2}
            isAnimationActive={false}
            dot={(props: { cx?: number; cy?: number; index?: number }) =>
              props.index === last && props.cx != null && props.cy != null ? (
                <circle key="last" cx={props.cx} cy={props.cy} r={3} fill={BRAND} stroke="#fff" strokeWidth={1.5} />
              ) : (
                <g key={`d${props.index}`} />
              )
            }
            activeDot={{ r: 4, fill: BRAND, stroke: '#fff', strokeWidth: 2 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
