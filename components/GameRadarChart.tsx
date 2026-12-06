import React from 'react';
import { GamePowerComponents, GameRunnerEntry } from '../services/gameTypes';

interface GameRadarChartProps {
  components: GamePowerComponents;
  compareComponents?: GamePowerComponents | null;
  primaryLabel?: string;
  compareLabel?: string;
  size?: number;
}

const AXES: Array<{ key: keyof Omit<GamePowerComponents, 'gate'>; label: string }> = [
  { key: 'form', label: 'Form' },
  { key: 'classHp', label: 'Sınıf' },
  { key: 'distance', label: 'Mesafe' },
  { key: 'surface', label: 'Zemin' },
  { key: 'weight', label: 'Kilo' },
  { key: 'jockey', label: 'Jokey' },
  { key: 'condition', label: 'Kondisyon' },
];

export const GameRadarChart: React.FC<GameRadarChartProps> = ({
  components,
  compareComponents = null,
  primaryLabel,
  compareLabel,
  size = 188,
}) => {
  const cx = size / 2;
  const cy = size / 2;
  const maxR = size * 0.34;
  const n = AXES.length;

  const pointAt = (idx: number, val: number) => {
    const angle = -Math.PI / 2 + (idx * Math.PI * 2) / n;
    const r = (Math.max(10, Math.min(100, val)) / 100) * maxR;
    return {
      x: Number((cx + Math.cos(angle) * r).toFixed(1)),
      y: Number((cy + Math.sin(angle) * r).toFixed(1)),
    };
  };

  const buildPolygon = (comp: GamePowerComponents) =>
    AXES.map((a, idx) => {
      const p = pointAt(idx, comp[a.key]);
      return `${p.x},${p.y}`;
    }).join(' ');

  return (
    <div className="flex flex-col items-center">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="overflow-visible select-none"
        aria-label="Güç Bileşenleri Radar Grafiği"
      >
        {[25, 50, 75, 100].map((lvl) => {
          const pts = AXES.map((_, idx) => {
            const p = pointAt(idx, lvl);
            return `${p.x},${p.y}`;
          }).join(' ');
          return (
            <polygon
              key={`ring-${lvl}`}
              points={pts}
              fill="none"
              stroke="rgba(148, 163, 184, 0.28)"
              strokeWidth={lvl === 50 ? 1.2 : 0.8}
              strokeDasharray={lvl === 50 ? '2 2' : undefined}
            />
          );
        })}

        {AXES.map((axis, idx) => {
          const outer = pointAt(idx, 100);
          const lblPos = pointAt(idx, 122);
          return (
            <g key={axis.key}>
              <line
                x1={cx}
                y1={cy}
                x2={outer.x}
                y2={outer.y}
                stroke="rgba(148, 163, 184, 0.25)"
                strokeWidth={0.9}
              />
              <text
                x={lblPos.x}
                y={lblPos.y}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize={9.5}
                fontWeight={700}
                fill="#475569"
              >
                {axis.label}
              </text>
            </g>
          );
        })}

        {compareComponents && (
          <polygon
            points={buildPolygon(compareComponents)}
            fill="rgba(59, 130, 246, 0.16)"
            stroke="#3b82f6"
            strokeWidth={1.6}
          />
        )}

        <polygon
          points={buildPolygon(components)}
          fill="rgba(217, 119, 6, 0.22)"
          stroke="#d97706"
          strokeWidth={2}
        />

        {AXES.map((axis, idx) => {
          const pt = pointAt(idx, components[axis.key]);
          return (
            <circle
              key={`dot-${axis.key}`}
              cx={pt.x}
              cy={pt.y}
              r={2.8}
              fill="#d97706"
              stroke="#ffffff"
              strokeWidth={1}
            />
          );
        })}
      </svg>

      {compareComponents && (primaryLabel || compareLabel) && (
        <div className="flex items-center gap-3 text-[10px] font-semibold text-slate-600 mt-1">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-xs bg-amber-600 inline-block" />
            <span>{primaryLabel || 'Seçili'}</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-xs bg-blue-500 inline-block" />
            <span>{compareLabel || 'Karşılaştırma'}</span>
          </span>
        </div>
      )}
    </div>
  );
};

export const MiniFormSparkline: React.FC<{ positions: number[] }> = ({ positions }) => {
  if (!positions || positions.length === 0) {
    return <span className="text-[10px] text-slate-400">İlk/Veri az</span>;
  }
  const w = 68;
  const h = 20;
  const pts = positions.map((pos, idx) => {
    const x = positions.length === 1 ? w / 2 : 5 + (idx / (positions.length - 1)) * (w - 10);
    const clampedPos = Math.max(1, Math.min(12, pos));
    const y = 3 + ((clampedPos - 1) / 11) * (h - 6);
    return { x, y, pos };
  });
  const d = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="overflow-visible shrink-0">
      <path d={d} fill="none" stroke="#059669" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
      {pts.map((p, idx) => (
        <circle
          key={idx}
          cx={p.x}
          cy={p.y}
          r={p.pos <= 3 ? 2.5 : 1.9}
          fill={p.pos === 1 ? '#d97706' : p.pos <= 3 ? '#059669' : '#64748b'}
        />
      ))}
    </svg>
  );
};

export const HorseComparisonGrid: React.FC<{ runners: GameRunnerEntry[] }> = ({ runners }) => {
  if (runners.length < 2) return null;
  const rows: Array<{ key: keyof GamePowerComponents; label: string }> = [
    { key: 'form', label: 'Form' },
    { key: 'classHp', label: 'Sınıf / HP' },
    { key: 'distance', label: 'Mesafe' },
    { key: 'surface', label: 'Zemin / Pist' },
    { key: 'weight', label: 'Kilo' },
    { key: 'jockey', label: 'Jokey' },
    { key: 'condition', label: 'Kondisyon' },
    { key: 'gate', label: 'Kulvar' },
  ];

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs text-left border-collapse">
        <thead>
          <tr className="border-b border-slate-300/60 text-slate-600">
            <th className="py-1.5 pr-2 font-bold">Kriter</th>
            {runners.map((r) => (
              <th key={r.horse.id} className="py-1.5 px-2 font-bold whitespace-nowrap">
                <span className="inline-flex items-center gap-1">
                  <span
                    className="w-2 h-3 rounded-xs shrink-0"
                    style={{ backgroundColor: r.power.silkPrimary }}
                  />
                  <span className="font-mono">#{r.horse.startNumber}</span>
                  <span className="truncate max-w-[92px] text-slate-900">{r.horse.name}</span>
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200/70">
          <tr className="bg-slate-200/40 font-bold">
            <td className="py-1.5 pr-2 text-slate-800">Güç Puanı</td>
            {runners.map((r) => (
              <td key={`tot-${r.horse.id}`} className="py-1.5 px-2 font-mono tabular-nums text-amber-700">
                {r.power.totalScore}/100 ({r.power.traits.runningStyle})
              </td>
            ))}
          </tr>
          {rows.map((row) => {
            const best = Math.max(...runners.map((r) => r.power.components[row.key]));
            return (
              <tr key={row.key}>
                <td className="py-1 pr-2 text-slate-600 font-medium">{row.label}</td>
                {runners.map((r) => {
                  const val = r.power.components[row.key];
                  return (
                    <td
                      key={`${row.key}-${r.horse.id}`}
                      className={`py-1 px-2 font-mono tabular-nums ${
                        val === best ? 'font-bold text-emerald-700' : 'text-slate-700'
                      }`}
                    >
                      {val}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
