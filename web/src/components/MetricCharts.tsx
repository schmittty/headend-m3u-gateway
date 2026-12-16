import React, { useState } from 'react';

export interface ChartDatum {
  key: string;
  label: string;
  value: number;
  secondary?: string;
}

interface LineChartCardProps {
  title: string;
  subtitle: string;
  unit?: string;
  data: ChartDatum[];
  valueColumnLabel: string;
  secondaryColumnLabel?: string;
}

export const LineChartCard: React.FC<LineChartCardProps> = ({
  title,
  subtitle,
  unit = '',
  data,
  valueColumnLabel,
  secondaryColumnLabel,
}) => {
  const [showTable, setShowTable] = useState(false);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 760;
  const height = 165;
  const padL = 32;
  const padR = 14;
  const padT = 12;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const rawMax = Math.max(...data.map((d) => d.value), 0);
  const maxVal = rawMax <= 4 ? 4 : Math.ceil(rawMax / 4) * 4;
  const ticks = [0, maxVal * 0.25, maxVal * 0.5, maxVal * 0.75, maxVal];

  const coords = data.map((d, idx) => {
    const x = padL + (data.length <= 1 ? 0 : (idx / (data.length - 1)) * plotW);
    const y = padT + plotH - (d.value / maxVal) * plotH;
    return { x, y, datum: d };
  });

  const polylinePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const labelIndices = data.length >= 6 ? [0, 6, 12, 18] : data.map((_, i) => i);

  return (
    <div className="gw-card p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
            {subtitle}
          </p>
        </div>
        {hoverIdx !== null && coords[hoverIdx] && (
          <div
            className="rounded border px-2.5 py-1 text-[11px] tabular-nums"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border)',
              color: 'var(--text-primary)',
            }}
          >
            <span className="font-semibold">{coords[hoverIdx].datum.label}:</span>{' '}
            {coords[hoverIdx].datum.value}
            {unit ? ` ${unit}` : ''}
            {coords[hoverIdx].datum.secondary ? ` (${coords[hoverIdx].datum.secondary})` : ''}
          </div>
        )}
      </div>

      <div className="mt-4 w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-40 w-full min-w-[340px]"
          role="img"
          aria-label={title}
        >
          {ticks.map((t, i) => {
            const y = padT + plotH - (t / maxVal) * plotH;
            return (
              <g key={i}>
                <line
                  x1={padL}
                  x2={width - padR}
                  y1={y}
                  y2={y}
                  stroke="var(--chart-grid)"
                  strokeWidth="1"
                />
                <text
                  x={padL - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fontSize="10"
                  fill="var(--text-muted)"
                >
                  {Number.isInteger(t) ? t : t.toFixed(1)}
                </text>
              </g>
            );
          })}

          {coords.length > 0 && (
            <polyline
              fill="none"
              stroke="var(--chart-line)"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={polylinePoints}
            />
          )}

          {coords.map((c, idx) => (
            <g
              key={c.datum.key}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              className="cursor-pointer"
            >
              <rect
                x={c.x - plotW / Math.max(data.length, 1) / 2}
                y={padT}
                width={plotW / Math.max(data.length, 1)}
                height={plotH}
                fill="transparent"
              />
              {(idx === coords.length - 1 || hoverIdx === idx || c.datum.value > 0) && (
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={hoverIdx === idx ? 4 : 2.5}
                  fill="var(--chart-line)"
                />
              )}
            </g>
          ))}

          {labelIndices.map((idx) => {
            const c = coords[idx];
            if (!c) return null;
            return (
              <text
                key={idx}
                x={c.x}
                y={height - 6}
                textAnchor={idx === 0 ? 'start' : 'middle'}
                fontSize="10"
                fill="var(--text-muted)"
              >
                {c.datum.label}
              </text>
            );
          })}
        </svg>
      </div>

      <button
        type="button"
        onClick={() => setShowTable((s) => !s)}
        className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: 'var(--accent-text)' }}
      >
        <span>{showTable ? '▾' : '▸'}</span>
        <span>{showTable ? 'Hide table' : 'Show as table'}</span>
      </button>

      {showTable && (
        <div
          className="mt-3 max-h-52 overflow-y-auto rounded-md border"
          style={{ borderColor: 'var(--border)' }}
        >
          <table className="w-full text-left text-xs">
            <thead
              className="sticky top-0 border-b"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--text-secondary)',
              }}
            >
              <tr>
                <th className="px-3 py-2 font-medium">Hour</th>
                <th className="px-3 py-2 font-medium">{valueColumnLabel}</th>
                {secondaryColumnLabel && <th className="px-3 py-2 font-medium">{secondaryColumnLabel}</th>}
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {data.map((d) => (
                <tr key={d.key}>
                  <td className="px-3 py-1.5 font-mono text-[11px]">{d.label}</td>
                  <td className="px-3 py-1.5 tabular-nums">
                    {d.value}
                    {unit ? ` ${unit}` : ''}
                  </td>
                  {secondaryColumnLabel && (
                    <td className="px-3 py-1.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                      {d.secondary || '—'}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

interface BarChartCardProps {
  title: string;
  subtitle: string;
  unit?: string;
  data: ChartDatum[];
  valueColumnLabel: string;
}

export const BarChartCard: React.FC<BarChartCardProps> = ({
  title,
  subtitle,
  unit = '',
  data,
  valueColumnLabel,
}) => {
  const [showTable, setShowTable] = useState(false);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 460;
  const height = 165;
  const padL = 30;
  const padR = 12;
  const padT = 12;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const rawMax = Math.max(...data.map((d) => d.value), 0);
  const maxVal = rawMax <= 3 ? 3 : Math.ceil(rawMax / 3) * 3;
  const ticks = [0, maxVal / 3, (maxVal * 2) / 3, maxVal];
  const step = plotW / Math.max(data.length, 1);
  const barW = Math.max(4, Math.min(12, step * 0.65));

  const labelIndices =
    data.length >= 28 ? [0, 7, 14, 21, data.length - 1] : data.map((_, i) => i);

  return (
    <div className="gw-card p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
            {subtitle}
          </p>
        </div>
        {hoverIdx !== null && data[hoverIdx] && (
          <div
            className="rounded border px-2.5 py-1 text-[11px] tabular-nums"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border)',
              color: 'var(--text-primary)',
            }}
          >
            <span className="font-semibold">{data[hoverIdx].label}:</span> {data[hoverIdx].value}
            {unit ? ` ${unit}` : ''}
          </div>
        )}
      </div>

      <div className="mt-4 w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-40 w-full min-w-[280px]"
          role="img"
          aria-label={title}
        >
          {ticks.map((t, i) => {
            const y = padT + plotH - (t / maxVal) * plotH;
            return (
              <g key={i}>
                <line
                  x1={padL}
                  x2={width - padR}
                  y1={y}
                  y2={y}
                  stroke="var(--chart-grid)"
                  strokeWidth="1"
                />
                <text
                  x={padL - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fontSize="10"
                  fill="var(--text-muted)"
                >
                  {Number.isInteger(t) ? t : t.toFixed(1)}
                </text>
              </g>
            );
          })}

          {data.map((d, idx) => {
            const cx = padL + idx * step + step / 2;
            const barH = d.value > 0 ? Math.max(2, (d.value / maxVal) * plotH) : 0;
            const y = padT + plotH - barH;
            return (
              <g
                key={d.key}
                onMouseEnter={() => setHoverIdx(idx)}
                onMouseLeave={() => setHoverIdx(null)}
                className="cursor-pointer"
              >
                <rect x={padL + idx * step} y={padT} width={step} height={plotH} fill="transparent" />
                {barH > 0 && (
                  <rect
                    x={cx - barW / 2}
                    y={y}
                    width={barW}
                    height={barH}
                    rx="2"
                    fill="var(--chart-bar)"
                    opacity={hoverIdx === null || hoverIdx === idx ? 1 : 0.65}
                  />
                )}
              </g>
            );
          })}

          {labelIndices.map((idx) => {
            const d = data[idx];
            if (!d) return null;
            const cx = padL + idx * step + step / 2;
            return (
              <text
                key={idx}
                x={cx}
                y={height - 6}
                textAnchor={idx === 0 ? 'start' : idx === data.length - 1 ? 'end' : 'middle'}
                fontSize="10"
                fill="var(--text-muted)"
              >
                {d.label}
              </text>
            );
          })}
        </svg>
      </div>

      <button
        type="button"
        onClick={() => setShowTable((s) => !s)}
        className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: 'var(--accent-text)' }}
      >
        <span>{showTable ? '▾' : '▸'}</span>
        <span>{showTable ? 'Hide table' : 'Show as table'}</span>
      </button>

      {showTable && (
        <div
          className="mt-3 max-h-52 overflow-y-auto rounded-md border"
          style={{ borderColor: 'var(--border)' }}
        >
          <table className="w-full text-left text-xs">
            <thead
              className="sticky top-0 border-b"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border)',
                color: 'var(--text-secondary)',
              }}
            >
              <tr>
                <th className="px-3 py-2 font-medium">Day</th>
                <th className="px-3 py-2 font-medium">{valueColumnLabel}</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {data.map((d) => (
                <tr key={d.key}>
                  <td className="px-3 py-1.5 font-mono text-[11px]">{d.label}</td>
                  <td className="px-3 py-1.5 tabular-nums">
                    {d.value}
                    {unit ? ` ${unit}` : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
