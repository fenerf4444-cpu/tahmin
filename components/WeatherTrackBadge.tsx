import React from 'react';
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Droplets,
  Moon,
  Sun,
  Wind,
} from 'lucide-react';
import { WeatherInfo } from '../types';

export interface WeatherIconMeta {
  Icon: React.ElementType;
  colorClass: string;
  label: string;
}

export function resolveWeatherVisual(weather?: WeatherInfo | null): WeatherIconMeta {
  const text = (weather?.text || '').toLocaleLowerCase('tr-TR');
  const mod = (weather?.hourly?.surfaceModifier || '').toLocaleLowerCase('tr-TR');
  const dirt = (weather?.dirtCondition || '').toLocaleLowerCase('tr-TR');
  const turf = (weather?.turfCondition || '').toLocaleLowerCase('tr-TR');
  const rain3h = weather?.hourly?.rain3hMm ?? 0;
  const rain24h = weather?.hourly?.rain24hMm ?? 0;
  const isNight = Boolean(weather?.isNight);

  if (text.includes('fırtına') || text.includes('gök gürültü') || text.includes('şimşek')) {
    return { Icon: CloudLightning, colorClass: 'text-amber-600', label: 'Fırtınalı' };
  }
  if (text.includes('kar') || text.includes('dolu')) {
    return { Icon: CloudSnow, colorClass: 'text-sky-600', label: 'Karlı / Soğuk' };
  }
  if (
    text.includes('sağanak') ||
    text.includes('yağmur') ||
    text.includes('yağış') ||
    mod.includes('yağışlı') ||
    dirt.includes('çamur') ||
    dirt.includes('sulu') ||
    turf.includes('ağır') ||
    rain3h >= 0.8 ||
    rain24h >= 4
  ) {
    return { Icon: CloudRain, colorClass: 'text-blue-600', label: 'Yağışlı / Ağır Pist' };
  }
  if (
    text.includes('çisenti') ||
    mod.includes('nemli') ||
    dirt.includes('ıslak') ||
    dirt.includes('nemli') ||
    turf.includes('yumuşak') ||
    rain24h >= 0.6
  ) {
    return { Icon: CloudDrizzle, colorClass: 'text-sky-700', label: 'Nemli / Yumuşak Pist' };
  }
  if (text.includes('sis') || text.includes('pus')) {
    return { Icon: CloudFog, colorClass: 'text-slate-500', label: 'Sisli' };
  }
  if (text.includes('parçalı') || text.includes('az bulut')) {
    return isNight
      ? { Icon: Moon, colorClass: 'text-indigo-600', label: 'Gece · Parçalı' }
      : { Icon: CloudSun, colorClass: 'text-amber-500', label: 'Parçalı Bulutlu' };
  }
  if (text.includes('bulut') || text.includes('kapalı')) {
    return { Icon: Cloud, colorClass: 'text-slate-600', label: 'Bulutlu' };
  }
  if (isNight) {
    return { Icon: Moon, colorClass: 'text-indigo-600', label: 'Gece · Açık' };
  }
  return { Icon: Sun, colorClass: 'text-amber-500', label: 'Güneşli / Açık' };
}

export function resolveTrackVisual(condition?: string): {
  Icon: React.ElementType;
  colorClass: string;
} {
  const cond = (condition || '').toLocaleLowerCase('tr-TR');
  if (cond.includes('çamur') || cond.includes('sulu') || cond.includes('ağır')) {
    return { Icon: CloudRain, colorClass: 'text-blue-700' };
  }
  if (cond.includes('ıslak') || cond.includes('nemli') || cond.includes('yumuşak')) {
    return { Icon: Droplets, colorClass: 'text-sky-700' };
  }
  return { Icon: Sun, colorClass: 'text-amber-600' };
}

interface WeatherTrackBadgeProps {
  weather?: WeatherInfo | null;
  compact?: boolean;
  showTrackConditions?: boolean;
  showHourlyExtras?: boolean;
  className?: string;
}

export const WeatherTrackBadge: React.FC<WeatherTrackBadgeProps> = ({
  weather,
  compact = false,
  showTrackConditions = true,
  showHourlyExtras = false,
  className = '',
}) => {
  if (!weather) return null;
  const { Icon: WeatherIcon, colorClass, label } = resolveWeatherVisual(weather);
  const dirtVis = resolveTrackVisual(weather.dirtCondition);
  const turfVis = resolveTrackVisual(weather.turfCondition);
  const windKmh = weather.hourly?.windSpeedKmh ? Math.round(weather.hourly.windSpeedKmh) : null;
  const rain24 = weather.hourly?.rain24hMm ?? 0;

  return (
    <span
      className={`inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-600 ${className}`}
      title={label}
    >
      <span className="inline-flex items-center gap-1 whitespace-nowrap">
        <WeatherIcon className={`w-3.5 h-3.5 shrink-0 ${colorClass}`} strokeWidth={2.3} />
        <span className="font-medium text-slate-800">
          {weather.text || label}
          {weather.temperature !== null && weather.temperature !== undefined
            ? ` ${weather.temperature}°C`
            : ''}
        </span>
      </span>

      {showTrackConditions && weather.dirtCondition && (
        <>
          <span className="text-slate-400" aria-hidden="true">
            ·
          </span>
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <dirtVis.Icon className={`w-3 h-3 shrink-0 ${dirtVis.colorClass}`} strokeWidth={2.2} />
            <span>Kum: {weather.dirtCondition}</span>
          </span>
        </>
      )}

      {showTrackConditions && !compact && weather.turfCondition && (
        <>
          <span className="text-slate-400" aria-hidden="true">
            ·
          </span>
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <turfVis.Icon className={`w-3 h-3 shrink-0 ${turfVis.colorClass}`} strokeWidth={2.2} />
            <span>Çim: {weather.turfCondition}</span>
          </span>
        </>
      )}

      {showHourlyExtras && weather.hourly && (
        <>
          {weather.hourly.surfaceModifier && (
            <>
              <span className="text-slate-400" aria-hidden="true">
                ·
              </span>
              <span className="font-mono tabular-nums text-slate-700 whitespace-nowrap">
                {weather.hourly.surfaceModifier}
                {rain24 > 0 ? ` (${rain24.toFixed(1)}mm)` : ''}
              </span>
            </>
          )}
          {windKmh !== null && windKmh > 0 && (
            <>
              <span className="text-slate-400" aria-hidden="true">
                ·
              </span>
              <span className="inline-flex items-center gap-1 font-mono tabular-nums whitespace-nowrap">
                <Wind className="w-3 h-3 text-slate-500 shrink-0" strokeWidth={2.1} />
                <span>{windKmh} km/sa</span>
              </span>
            </>
          )}
        </>
      )}
    </span>
  );
};

export default WeatherTrackBadge;
