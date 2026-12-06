import { HourlyWeatherMetrics } from '../types';
import { loadWeatherCache, saveWeatherCache } from './localDb';
import { politeFetchText, updateProviderStatus } from './providerContract';

interface GeoCoords {
  lat: number;
  lon: number;
}

const HIPPODROME_COORDS: Record<string, GeoCoords> = {
  istanbul: { lat: 40.985, lon: 28.887 },
  veliefendi: { lat: 40.985, lon: 28.887 },
  ankara: { lat: 39.946, lon: 32.658 },
  izmir: { lat: 38.382, lon: 27.145 },
  sirinyer: { lat: 38.382, lon: 27.145 },
  bursa: { lat: 40.236, lon: 29.018 },
  osmangazi: { lat: 40.236, lon: 29.018 },
  adana: { lat: 36.994, lon: 35.252 },
  yesiloba: { lat: 36.994, lon: 35.252 },
  kocaeli: { lat: 40.728, lon: 30.025 },
  kartepe: { lat: 40.728, lon: 30.025 },
  antalya: { lat: 37.018, lon: 30.635 },
  dosemealti: { lat: 37.018, lon: 30.635 },
  sanliurfa: { lat: 37.129, lon: 38.943 },
  elazig: { lat: 38.641, lon: 39.322 },
  diyarbakir: { lat: 37.896, lon: 40.132 },
  // Major foreign simulcast tracks
  gulfstream: { lat: 25.978, lon: -80.138 },
  tampa: { lat: 28.051, lon: -82.651 },
  santaanita: { lat: 34.139, lon: -118.043 },
  aqueduct: { lat: 40.673, lon: -73.831 },
  belmont: { lat: 40.713, lon: -73.726 },
  churchill: { lat: 38.202, lon: -85.77 },
  keeneland: { lat: 38.046, lon: -84.609 },
  newmarket: { lat: 52.238, lon: 0.38 },
  ascot: { lat: 51.416, lon: -0.677 },
  kempton: { lat: 51.419, lon: -0.409 },
  lingfield: { lat: 51.17, lon: -0.008 },
  wolverhampton: { lat: 52.599, lon: -2.104 },
  chantilly: { lat: 49.188, lon: 2.473 },
  longchamp: { lat: 48.859, lon: 2.232 },
  deauville: { lat: 49.354, lon: 0.081 },
  meydan: { lat: 25.156, lon: 55.301 },
  shatin: { lat: 22.399, lon: 114.205 },
  happyvalley: { lat: 22.273, lon: 114.181 },
  chile: { lat: -33.42, lon: -70.663 },
  clubhipico: { lat: -33.458, lon: -70.669 },
  vaal: { lat: -26.75, lon: 27.95 },
  turffontein: { lat: -26.245, lon: 28.04 },
  greyville: { lat: -29.845, lon: 31.015 },
};

const memWeatherCache = new Map<string, HourlyWeatherMetrics>();
const inFlightWeather = new Map<string, Promise<HourlyWeatherMetrics | null>>();

function normalizeLocationKey(raw: string): string {
  return (raw || '')
    .toLocaleLowerCase('tr-TR')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z]/g, '');
}

export function resolveHippodromeCoords(cityOrName: string): GeoCoords | null {
  const norm = normalizeLocationKey(cityOrName);
  if (!norm) return null;
  for (const [k, coords] of Object.entries(HIPPODROME_COORDS)) {
    if (norm.includes(k) || k.includes(norm)) {
      return coords;
    }
  }
  return null;
}

function formatYmdDash(ymd: string): string {
  if (!/^\d{8}$/.test(ymd)) return '';
  return `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
}

function classifySurfaceModifier(
  rain3h: number,
  rain24h: number,
  rain72h: number,
  soilMoisture?: number | null
): HourlyWeatherMetrics['surfaceModifier'] {
  const sm = typeof soilMoisture === 'number' && Number.isFinite(soilMoisture) ? soilMoisture : null;
  if (rain3h >= 2.5 || rain24h >= 10 || rain72h >= 22 || (sm !== null && sm >= 0.36)) {
    return 'Yağışlı / Ağır Pist';
  }
  if (rain3h >= 0.6 || rain24h >= 3.5 || rain72h >= 9 || (sm !== null && sm >= 0.29)) {
    return 'Nemli / Ağırlaşan';
  }
  if (rain24h >= 0.8 || rain72h >= 3.0 || (sm !== null && sm >= 0.23)) {
    return 'Hafif Nemli';
  }
  return 'Kuru / Hızlı';
}

/**
 * Select the strict zero-leakage Open-Meteo endpoint:
 * - Past dates (`dateYmd < todayYmd`) MUST use `historical-forecast-api.open-meteo.com/v1/forecast`
 *   with `timezone=UTC` (never post-hoc reanalysis archive) so backtests reflect pre-race forecasts.
 * - Live / today / upcoming dates use `api.open-meteo.com/v1/forecast` with `timezone=UTC`.
 */
export function buildOpenMeteoUrl(params: {
  lat: number;
  lon: number;
  startIso: string;
  endIso: string;
  isHistoricalReconstructed: boolean;
}): { url: string; providerId: string; source: HourlyWeatherMetrics['source'] } {
  const hourlyFields =
    'precipitation,wind_speed_10m,wind_direction_10m,wind_gusts_10m,surface_pressure,soil_moisture_0_to_7cm,temperature_2m,relative_humidity_2m';
  if (params.isHistoricalReconstructed) {
    return {
      url: `https://historical-forecast-api.open-meteo.com/v1/forecast?latitude=${params.lat}&longitude=${params.lon}&start_date=${params.startIso}&end_date=${params.endIso}&hourly=${hourlyFields}&timezone=UTC`,
      providerId: 'open_meteo_hist_forecast',
      source: 'OPEN_METEO_HIST_FORECAST',
    };
  }
  return {
    url: `https://api.open-meteo.com/v1/forecast?latitude=${params.lat}&longitude=${params.lon}&hourly=${hourlyFields}&past_days=3&forecast_days=2&timezone=UTC`,
    providerId: 'open_meteo_forecast',
    source: 'OPEN_METEO_FORECAST',
  };
}

export async function fetchHippodromeHourlyWeather(
  cityOrName: string,
  dateYmd: string,
  targetHourLocalTr = 15
): Promise<HourlyWeatherMetrics | null> {
  const coords = resolveHippodromeCoords(cityOrName);
  if (!coords || !/^\d{8}$/.test(dateYmd)) return null;

  const clampedTrHour = Math.max(0, Math.min(23, Math.round(targetHourLocalTr)));
  const cacheKey = `${coords.lat.toFixed(2)}_${coords.lon.toFixed(2)}_${dateYmd}_${clampedTrHour}_utc_v2`;

  if (memWeatherCache.has(cacheKey)) {
    return memWeatherCache.get(cacheKey)!;
  }
  if (inFlightWeather.has(cacheKey)) {
    return inFlightWeather.get(cacheKey)!;
  }

  const p = (async (): Promise<HourlyWeatherMetrics | null> => {
    try {
      const idbHit = await loadWeatherCache(cacheKey);
      if (idbHit) {
        memWeatherCache.set(cacheKey, idbHit);
        return idbHit;
      }

      const now = new Date();
      const todayYmd = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(
        2,
        '0'
      )}${String(now.getUTCDate()).padStart(2, '0')}`;

      const year = Number(dateYmd.slice(0, 4));
      const month = Number(dateYmd.slice(4, 6)) - 1;
      const day = Number(dateYmd.slice(6, 8));

      // Convert Turkey time (UTC+3) to exact UTC ISO hour
      const targetUtcDate = new Date(Date.UTC(year, month, day, clampedTrHour - 3, 0, 0));
      const startUtcDate = new Date(targetUtcDate.getTime() - 3 * 86400_000);
      const startIso = startUtcDate.toISOString().slice(0, 10);
      const endIso = formatYmdDash(dateYmd);
      const targetUtcIsoHour = `${targetUtcDate.toISOString().slice(0, 13)}:00`;

      const isHistoricalReconstructed = dateYmd < todayYmd;
      const { url: directUrl, providerId, source } = buildOpenMeteoUrl({
        lat: coords.lat,
        lon: coords.lon,
        startIso,
        endIso,
        isHistoricalReconstructed,
      });

      const isBrowser = typeof window !== 'undefined';
      const fetchUrl = isBrowser
        ? `/api/feed-relay?ch=weather&lat=${coords.lat}&lon=${coords.lon}&start=${encodeURIComponent(
            startIso
          )}&end=${encodeURIComponent(endIso)}&hist=${isHistoricalReconstructed ? '1' : '0'}`
        : directUrl;

      const outcome = await politeFetchText(fetchUrl, {
        providerId,
        hostKey: isBrowser
          ? 'weather_relay'
          : isHistoricalReconstructed
            ? 'historical-forecast-api.open-meteo.com'
            : 'api.open-meteo.com',
        timeoutMs: 6500,
        max5xxRetries: 1,
        ...(isBrowser ? { headers: { 'X-GanyanRadar-Client': '1' } } : {}),
      });

      if (!outcome.ok || !outcome.text) {
        return null;
      }

      const json = JSON.parse(outcome.text);
      const hourly = json?.hourly;
      const times: string[] = Array.isArray(hourly?.time) ? hourly.time : [];
      if (times.length === 0) {
        updateProviderStatus(providerId, 'SCHEMA_CHANGED', outcome.status);
        return null;
      }

      let targetIdx = times.findIndex((t) => t === targetUtcIsoHour);
      if (targetIdx < 0) {
        targetIdx = times.findIndex((t) => t.startsWith(targetUtcDate.toISOString().slice(0, 10)));
      }
      if (targetIdx < 0) {
        targetIdx = times.length - 1;
      }

      const precip: number[] = Array.isArray(hourly.precipitation) ? hourly.precipitation : [];
      const winds: number[] = Array.isArray(hourly.wind_speed_10m) ? hourly.wind_speed_10m : [];
      const windDirs: number[] = Array.isArray(hourly.wind_direction_10m)
        ? hourly.wind_direction_10m
        : [];
      const gusts: number[] = Array.isArray(hourly.wind_gusts_10m) ? hourly.wind_gusts_10m : [];
      const pressures: number[] = Array.isArray(hourly.surface_pressure) ? hourly.surface_pressure : [];
      const soilMoistures: number[] = Array.isArray(hourly.soil_moisture_0_to_7cm)
        ? hourly.soil_moisture_0_to_7cm
        : [];
      const temps: number[] = Array.isArray(hourly.temperature_2m) ? hourly.temperature_2m : [];
      const hums: number[] = Array.isArray(hourly.relative_humidity_2m)
        ? hourly.relative_humidity_2m
        : [];

      const sumRange = (hoursBack: number): number => {
        const from = Math.max(0, targetIdx - hoursBack + 1);
        let acc = 0;
        for (let i = from; i <= targetIdx; i++) {
          const val = Number(precip[i]);
          if (!isNaN(val) && val > 0) acc += val;
        }
        return Number(acc.toFixed(1));
      };

      const rain3hMm = sumRange(3);
      const rain6hMm = sumRange(6);
      const rain24hMm = sumRange(24);
      const rain72hMm = sumRange(72);
      const windSpeedKmh = Number((Number(winds[targetIdx]) || 0).toFixed(1));
      const windDirDeg = Math.round(Number(windDirs[targetIdx]) || 0);
      const gustVal = Number(gusts[targetIdx]);
      const pressureVal = Number(pressures[targetIdx]);
      const soilVal = Number(soilMoistures[targetIdx]);
      const tempVal = Number(temps[targetIdx]);
      const humVal = Number(hums[targetIdx]);

      const soilMoisture0to7cm =
        soilMoistures.length > 0 && Number.isFinite(soilVal)
          ? Number(soilVal.toFixed(3))
          : null;

      const metrics: HourlyWeatherMetrics = {
        rain3hMm,
        rain6hMm,
        rain24hMm,
        rain72hMm,
        windSpeedKmh,
        windDirDeg,
        windGustsKmh: gusts.length > 0 && Number.isFinite(gustVal) ? Number(gustVal.toFixed(1)) : null,
        surfacePressureHpa:
          pressures.length > 0 && Number.isFinite(pressureVal) ? Math.round(pressureVal) : null,
        soilMoisture0to7cm,
        tempC: isNaN(tempVal) ? null : Number(tempVal.toFixed(1)),
        humidityPct: isNaN(humVal) ? null : Math.round(humVal),
        surfaceModifier: classifySurfaceModifier(rain3hMm, rain24hMm, rain72hMm, soilMoisture0to7cm),
        source,
        ingestMode: isHistoricalReconstructed ? 'RECONSTRUCTED' : 'LIVE',
        forecastIssuedAtUtc: new Date().toISOString(),
        fetchedAt: Date.now(),
      };

      memWeatherCache.set(cacheKey, metrics);
      saveWeatherCache(cacheKey, metrics).catch(() => {});
      return metrics;
    } catch {
      return null;
    } finally {
      inFlightWeather.delete(cacheKey);
    }
  })();

  inFlightWeather.set(cacheKey, p);
  return p;
}
