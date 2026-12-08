export function formatRaceTime(totalSec: number, decimals = 2): string {
  const safe = Number.isFinite(totalSec) ? Math.max(0, totalSec) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe - mins * 60;
  const secStr = secs.toFixed(decimals).padStart(decimals + 3, '0');
  if (mins > 0) {
    return `${mins}.${secStr}`;
  }
  return secs.toFixed(decimals);
}

export function formatRaceTimeSpoken(totalSec: number): string {
  const safe = Number.isFinite(totalSec) ? Math.max(0, totalSec) : 0;
  const mins = Math.floor(safe / 60);
  const wholeSecs = Math.floor(safe % 60);
  const centis = Math.round((safe - Math.floor(safe)) * 100);
  if (mins > 0) {
    return `${mins} dakika ${wholeSecs} saniye ${centis} salise`;
  }
  return `${wholeSecs} saniye ${centis} salise`;
}
