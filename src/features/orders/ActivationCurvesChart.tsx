import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { format } from 'date-fns'
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { ActivationCurve } from './orderCohorts'

/**
 * Ordinal purple ramp, oldest month lightest → newest darkest (validated:
 * monotone lightness, light end 2.9:1 on white). Indexed from the newest so
 * the latest month is always the darkest line.
 */
const RAMP_NEWEST_FIRST = ['#342579', '#5238c0', '#7253e3', '#9C87F8']

/**
 * Share of shipped Sparkies activated by day since shipping, one line per
 * order month. Lower or flatter newer lines mean activation got worse or slower.
 */
export function ActivationCurvesChart({ curves, windowDays }: { curves: ActivationCurve[]; windowDays: number }) {
  const { t } = useTranslation()
  const series = useMemo(
    () =>
      curves.map((c, i) => ({
        ...c,
        label: `${format(c.month, 'MMM yyyy')} · ${c.sparkies}`,
        color: RAMP_NEWEST_FIRST[curves.length - 1 - i] ?? RAMP_NEWEST_FIRST[RAMP_NEWEST_FIRST.length - 1],
      })),
    [curves],
  )
  const data = useMemo(() => {
    const days = Math.max(0, ...curves.map((c) => c.byDay.length))
    return Array.from({ length: days }, (_, day) => {
      const row: Record<string, number | null> = { day }
      for (const c of curves)
        row[c.key] = c.byDay[day] == null ? null : Math.round((c.byDay[day] as number) * 1000) / 10
      return row
    })
  }, [curves])

  if (curves.length === 0) {
    return <p className="py-6 text-center text-13 text-text-gray">{t('orders.cohortsCurvesEmpty')}</p>
  }

  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 4, left: -8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#D5D3CE" vertical={false} />
          <XAxis
            dataKey="day"
            type="number"
            domain={[0, 'dataMax']}
            ticks={[0, 7, windowDays, 30, 45, 60].filter((d) => d < data.length)}
            tick={{ fontSize: 11, fill: '#696969' }}
            tickFormatter={(d: number) => `${d}d`}
          />
          <YAxis
            domain={[0, 100]}
            ticks={[0, 25, 50, 75, 100]}
            tick={{ fontSize: 11, fill: '#696969' }}
            tickFormatter={(v: number) => `${v}%`}
          />
          <Tooltip
            cursor={{ stroke: '#9C87F8' }}
            contentStyle={{ borderRadius: 12, border: '1px solid #D5D3CE', fontSize: 12 }}
            labelFormatter={(day: number) => t('orders.cohortsCurvesDay', { day })}
            formatter={(value: number, _name, item) => [
              `${value}%`,
              series.find((s) => s.key === item.dataKey)?.label ?? String(item.dataKey),
            ]}
          />
          <Legend
            wrapperStyle={{ fontSize: 12 }}
            formatter={(value: string) => <span className="text-dark-blue">{value}</span>}
          />
          {series.map((s) => (
            <Line
              key={s.key}
              dataKey={s.key}
              name={s.label}
              type="monotone"
              stroke={s.color}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4, stroke: '#fff', strokeWidth: 2 }}
              connectNulls={false}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
