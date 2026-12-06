import { StewardsIncident, StewardsIncidentType } from '../types';

function classifyIncidentType(text: string): StewardsIncidentType {
  const s = text.toLocaleLowerCase('tr-TR');
  if (s.includes('diskalifiye')) return 'DISQUALIFIED';
  if (s.includes('koşmaz') || s.includes('kosmaz') || s.includes('yarıştan çık')) return 'DNF';
  if (s.includes('protesto')) return 'PROTEST';
  if (s.includes('geç çıkış') || s.includes('gec cikis') || s.includes('startta')) return 'LATE_BREAK';
  if (s.includes('faul') || s.includes('engel') || s.includes('sıkış') || s.includes('çarp')) {
    return 'INTERFERENCE';
  }
  if (s.includes('dışa') || s.includes('savrul') || s.includes('geniş')) return 'WIDE_TRIP';
  if (s.includes('jokey') || s.includes('ihtar') || s.includes('ceza') || s.includes('para cezası')) {
    return 'JOCKEY_PENALTY';
  }
  if (s.includes('veteriner') || s.includes('kanama') || s.includes('sakat')) return 'HEALTH_EVENT';
  return 'OTHER';
}

function classifyRacePhase(text: string): StewardsIncident['racePhase'] {
  const s = text.toLocaleLowerCase('tr-TR');
  if (s.includes('start') || s.includes('çıkış')) return 'START';
  if (s.includes('viraj') || s.includes('dönemeç')) return 'TURN';
  if (s.includes('düzlük') || s.includes('son 200') || s.includes('son 400')) return 'FINAL_STRAIGHT';
  if (s.includes('koşu sonrası') || s.includes('protesto')) return 'POST_RACE';
  return 'UNKNOWN';
}

/**
 * Extract structured, verified Steward incidents directly from TJK ebayi `sonuclar` race JSON.
 * Never fabricates missing events.
 */
export function parseStewardsFromResultsJson(
  raceJson: any,
  raceDate?: string
): StewardsIncident[] {
  if (!raceJson) return [];
  const raceId = raceJson.KOD ? String(raceJson.KOD) : null;
  const incidents: StewardsIncident[] = [];
  const runners: any[] = raceJson.atlar || raceJson.ATLAR || [];

  runners.forEach((a) => {
    const horseId = a?.KOD && String(a.KOD) !== '0' ? String(a.KOD).trim() : null;
    const horseName = a?.AD ? String(a.AD).trim() : undefined;
    const startNumber = a?.NO ? String(a.NO).trim() : undefined;

    if (a?.GECCIKIS_BOY) {
      const lb = String(a.GECCIKIS_BOY).replace(/\s+/g, ' ').trim();
      if (lb && lb !== '-') {
        const boyMatch = lb.match(/([0-9]+(?:[.,][0-9]+)?)/);
        const boys = boyMatch ? parseFloat(boyMatch[1].replace(',', '.')) : 2;
        incidents.push({
          horseId,
          horseName,
          startNumber,
          raceId,
          raceDate,
          incidentType: 'LATE_BREAK',
          racePhase: 'START',
          severity: Math.min(1, Math.max(0.2, boys / 6)),
          source: 'TJK_SONUCLAR_JSON',
          publishedAt: raceDate || null,
          extractionConfidence: 0.96,
          verified: true,
          description: `${startNumber ? `#${startNumber} ` : ''}${horseName || 'Safkan'} startta ${lb} geç çıkış yaptı.`,
        });
      }
    }

    if (a?.KOSMAZ) {
      incidents.push({
        horseId,
        horseName,
        startNumber,
        raceId,
        raceDate,
        incidentType: 'DNF',
        racePhase: 'START',
        severity: 1,
        source: 'TJK_SONUCLAR_JSON',
        publishedAt: raceDate || null,
        extractionConfidence: 1,
        verified: true,
        description: `${startNumber ? `#${startNumber} ` : ''}${horseName || 'Safkan'} koşudan çıkarıldı (KOŞMAZ).`,
      });
    }
  });

  // Optional structured steward notes inside JSON if present
  const rawNotes = raceJson.KOMISER_KARARI || raceJson.RAPOR || raceJson.NOTLAR || '';
  if (typeof rawNotes === 'string' && rawNotes.trim().length > 8) {
    incidents.push({
      horseId: null,
      raceId,
      raceDate,
      incidentType: classifyIncidentType(rawNotes),
      racePhase: classifyRacePhase(rawNotes),
      severity: 0.5,
      source: 'TJK_STEWARDS_REPORT',
      publishedAt: raceDate || null,
      extractionConfidence: 0.85,
      verified: true,
      description: rawNotes.replace(/\s+/g, ' ').trim().slice(0, 320),
    });
  }

  return incidents;
}

/**
 * Parse authentic steward comments & chronometric/CSV links from TJK GunlukYarisSonuclari HTML.
 */
export function parseStewardsAndLinksFromHtml(
  html: string,
  raceDate?: string
): {
  incidentsByRaceCode: Map<string, StewardsIncident[]>;
  chronometricLinks: Array<{ label: string; url: string }>;
} {
  const incidentsByRaceCode = new Map<string, StewardsIncident[]>();
  const chronometricLinks: Array<{ label: string; url: string }> = [];
  if (!html || typeof DOMParser === 'undefined') {
    return { incidentsByRaceCode, chronometricLinks };
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  // Discover real chronometric / CSV / steward PDF links without fabricating URLs
  const seenUrls = new Set<string>();
  Array.from(doc.querySelectorAll('a[href]')).forEach((a) => {
    const href = (a.getAttribute('href') || '').trim();
    const label = (a.textContent || '').replace(/\s+/g, ' ').trim();
    const low = `${href} ${label}`.toLocaleLowerCase('tr-TR');
    if (
      href &&
      (low.includes('.csv') ||
        low.includes('kronometrik') ||
        low.includes('derece') ||
        low.includes('komiser') ||
        low.includes('rapor'))
    ) {
      const absUrl = href.startsWith('http')
        ? href
        : href.startsWith('/')
          ? `https://www.tjk.org${href}`
          : `https://www.tjk.org/${href}`;
      if (!seenUrls.has(absUrl)) {
        seenUrls.add(absUrl);
        chronometricLinks.push({
          label: label || 'Resmi Rapor / Veri',
          url: absUrl,
        });
      }
    }
  });

  // Extract steward notes inside race containers (`div[id^="kosubilgisi-"]`)
  Array.from(doc.querySelectorAll('div[id^="kosubilgisi-"]')).forEach((div) => {
    const raceCode = div.id.replace('kosubilgisi-', '').trim();
    if (!raceCode) return;

    const noteBlocks = Array.from(
      div.querySelectorAll('p, div.komiser, div.alert, div.note, span.komiser, li')
    )
      .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
      .filter((txt) => {
        if (txt.length < 18 || txt.length > 600) return false;
        const low = txt.toLocaleLowerCase('tr-TR');
        return (
          low.includes('komiser') ||
          low.includes('protesto') ||
          low.includes('geç çıkış') ||
          low.includes('diskalifiye') ||
          low.includes('engel') ||
          low.includes('koşmaz') ||
          low.includes('ihtar') ||
          low.includes('veteriner')
        );
      });

    if (noteBlocks.length > 0) {
      const uniqueNotes = Array.from(new Set(noteBlocks)).slice(0, 4);
      incidentsByRaceCode.set(
        raceCode,
        uniqueNotes.map((desc) => ({
          horseId: null,
          raceId: raceCode,
          raceDate,
          incidentType: classifyIncidentType(desc),
          racePhase: classifyRacePhase(desc),
          severity: null,
          source: 'TJK_STEWARDS_REPORT',
          publishedAt: raceDate || null,
          extractionConfidence: 0.78,
          verified: true,
          description: desc,
        }))
      );
    }
  });

  return {
    incidentsByRaceCode,
    chronometricLinks: chronometricLinks.slice(0, 8),
  };
}
