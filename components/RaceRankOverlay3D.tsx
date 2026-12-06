import React, { useMemo } from 'react';
import { Flag } from 'lucide-react';
import { RaceFieldRunnerInput } from '../services/gameTypes';

export interface RankedFieldRunner extends RaceFieldRunnerInput {
  rank: number;
  gapMeters: number;
}

export function computeDistanceRanks(runners: RaceFieldRunnerInput[]): RankedFieldRunner[] {
  if (runners.length === 0) return [];

  const sorted = [...runners].sort((a, b) => {
    if (a.finished && b.finished) {
      const ftDiff = (a.finishTimeMs ?? 0) - (b.finishTimeMs ?? 0);
      if (ftDiff !== 0) return ftDiff;
    }
    if (a.finished !== b.finished) {
      return a.finished ? -1 : 1;
    }
    const distDiff = a.distanceToFinishMeters - b.distanceToFinishMeters;
    if (Math.abs(distDiff) > 0.001) return distDiff;
    const sDiff = b.s - a.s;
    if (Math.abs(sDiff) > 0.001) return sDiff;
    return b.powerScore - a.powerScore;
  });

  const leaderDist = sorted[0]?.distanceToFinishMeters ?? 0;

  return sorted.map((runner, idx) => ({
    ...runner,
    rank: idx + 1,
    gapMeters: Math.max(0, Math.round(runner.distanceToFinishMeters - leaderDist)),
  }));
}

interface RaceRankOverlay3DProps {
  runners: RaceFieldRunnerInput[];
  distanceMeters: number;
  variant?: 'hub' | 'live';
  isLiveRace?: boolean;
  title?: string;
}

export const RaceRankOverlay3D: React.FC<RaceRankOverlay3DProps> = ({
  runners,
  distanceMeters,
  variant = 'hub',
  isLiveRace = false,
  title,
}) => {
  const ranked = useMemo(() => computeDistanceRanks(runners), [runners]);
  if (ranked.length === 0) return null;

  const leader = ranked[0];
  const player = ranked.find((r) => r.isPlayer) || leader;
  const totalDist = Math.max(1, distanceMeters);
  const playerProgressPct = Math.max(
    2,
    Math.min(98, ((totalDist - player.distanceToFinishMeters) / totalDist) * 100)
  );

  // Pick compact field slice around top 3 + player so overlay stays uncluttered
  const compactList = useMemo(() => {
    if (variant === 'live') {
      return ranked.slice(0, 7);
    }
    const topFour = ranked.slice(0, 4);
    if (!topFour.some((r) => r.id === player.id)) {
      return [...topFour.slice(0, 3), player];
    }
    return topFour;
  }, [ranked, player, variant]);

  return (
    <div
      className={`rounded-xl border border-white/15 bg-[#080d14]/90 text-slate-100 select-none ${
        variant === 'live' ? 'px-2.5 py-1.5' : 'px-2.5 py-2 shrink-0'
      }`}
    >
      {/* Header Telemetry Row */}
      <div className="flex items-center justify-between gap-2 text-[11px] mb-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono font-extrabold text-amber-400 tabular-nums shrink-0">
            SIRA {player.rank}/{ranked.length}
          </span>
          <span className="font-bold text-white truncate">
            #{player.startNumber} {player.name}
          </span>
          {title && variant === 'hub' && (
            <span className="hidden sm:inline text-[10px] text-slate-400 truncate">
              · {title}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 font-mono tabular-nums text-[10.5px] shrink-0">
          <span className="text-emerald-300 font-bold">
            {isLiveRace
              ? player.finished
                ? 'FİNİŞ'
                : `Finişe ${player.distanceToFinishMeters}m`
              : `${distanceMeters}m Start`}
          </span>
          {player.rank > 1 && isLiveRace && (
            <span className="text-amber-300">+{player.gapMeters}m</span>
          )}
          <span
            className={`px-1.5 py-0.5 rounded text-[9px] font-sans font-bold uppercase tracking-wide ${
              isLiveRace
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                : 'bg-white/10 text-slate-300'
            }`}
          >
            {isLiveRace ? 'Canlı Mesafe' : 'Pist Önizleme'}
          </span>
        </div>
      </div>

      {/* 3D Track Progress Projection Strip (Start -> Finish Line) */}
      <div className="relative h-5 rounded-lg bg-[#0d1624] border border-white/10 px-2 flex items-center overflow-hidden">
        <div className="absolute inset-x-2 h-[2px] bg-white/10" />
        {/* Player Progress Fill */}
        <div
          className="absolute left-2 h-[2px] bg-amber-400/60 transition-[width] duration-100"
          style={{ width: `calc(${playerProgressPct}% - 8px)` }}
        />

        {/* Runner Dots positioned strictly by distance to finish */}
        {ranked.map((r) => {
          const pct = Math.max(
            2,
            Math.min(97, ((totalDist - r.distanceToFinishMeters) / totalDist) * 100)
          );
          return (
            <div
              key={`field-dot-${r.id}`}
              title={`#${r.startNumber} ${r.name} · ${r.rank}. (${r.distanceToFinishMeters}m)`}
              className={`absolute -translate-x-1/2 -translate-y-1/2 top-1/2 flex items-center justify-center transition-[left] duration-100 ${
                r.isPlayer
                  ? 'z-20 w-4 h-4 rounded-full bg-amber-400 text-slate-950 font-mono text-[9px] font-extrabold border border-white shadow'
                  : r.rank === 1
                    ? 'z-10 w-3 h-3 rounded-full border border-white/90'
                    : 'z-0 w-2 h-2 rounded-full opacity-80'
              }`}
              style={{
                left: `${pct}%`,
                backgroundColor: r.isPlayer ? undefined : r.silkPrimary,
              }}
            >
              {r.isPlayer ? r.rank : null}
            </div>
          );
        })}

        {/* Finish Line Marker */}
        <div className="ml-auto flex items-center gap-0.5 text-[9px] font-mono font-bold text-rose-300 z-10 bg-[#0d1624]/90 pl-1">
          <Flag className="w-2.5 h-2.5 text-rose-400" />
          <span>0m</span>
        </div>
      </div>

      {/* Field Order Strip */}
      <div className="mt-1.5 flex items-center gap-1 overflow-x-auto no-scrollbar">
        {compactList.map((r) => (
          <div
            key={`rank-chip-${r.id}`}
            className={`px-1.5 py-0.5 rounded text-[10px] whitespace-nowrap inline-flex items-center gap-1 shrink-0 border ${
              r.isPlayer
                ? 'bg-amber-500/20 border-amber-400/70 text-amber-200 font-extrabold'
                : r.rank === 1
                  ? 'bg-white/10 border-white/15 text-white font-bold'
                  : 'bg-white/[0.03] border-white/5 text-slate-300'
            }`}
          >
            <span className="font-mono font-extrabold text-amber-400 tabular-nums">{r.rank}.</span>
            <span
              className="w-1.5 h-2.5 rounded-xs shrink-0"
              style={{ backgroundColor: r.silkPrimary }}
            />
            <span className="truncate max-w-[72px]">#{r.startNumber} {r.name}</span>
            <span className="font-mono text-[9px] text-slate-400 tabular-nums">
              {r.finished ? 'Bitti' : `${r.distanceToFinishMeters}m`}
            </span>
          </div>
        ))}
        {ranked.length > compactList.length && (
          <span className="text-[9.5px] font-mono text-slate-400 px-1 shrink-0">
            +{ranked.length - compactList.length} at
          </span>
        )}
      </div>
    </div>
  );
};

export default RaceRankOverlay3D;
