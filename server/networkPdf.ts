import fs from 'fs';
import path from 'path';
import { CityConfig, CityId, ensureCacheDir, StaticNetworkData } from './providers/types';

const CACHE_DIR = '/tmp/mouv49-gtfs-cache';

export interface NetworkPdfMeta {
  cityId: CityId;
  networkName: string;
  portalUrl: string;
  filename: string;
  hasOfficialPdf: boolean;
}

const PORTAL_INFO: Record<CityId, { portalUrl: string; filename: string; hasOfficialPdf: boolean }> = {
  angers: {
    portalUrl: 'https://www.irigo.fr/plans-et-horaires/plans-du-reseau',
    filename: 'plan-reseau-irigo-angers.pdf',
    hasOfficialPdf: true,
  },
  saumur: {
    portalUrl: 'https://ogalo-saumurvaldeloire.fr/ogalo-bus/plan/',
    filename: 'plan-reseau-ogalo-saumur.pdf',
    hasOfficialPdf: true,
  },
  cholet: {
    portalUrl: 'https://www.choletbus.fr/se-deplacer/plans/',
    filename: 'plan-reseau-choletbus-cholet.pdf',
    hasOfficialPdf: true,
  },
  paris: {
    portalUrl: 'https://www.iledefrance-mobilites.fr/plans',
    filename: 'plan-reseau-idfm-ratp-paris.pdf',
    hasOfficialPdf: true,
  },
  nantes: {
    portalUrl: 'https://naolib.fr/fr/transports-en-commun/tram-bus-navibus',
    filename: 'plan-reseau-naolib-nantes.pdf',
    hasOfficialPdf: true,
  },
  lemans: {
    portalUrl: 'https://www.setram.fr/se-deplacer/plans/',
    filename: 'plan-reseau-setram-lemans.pdf',
    hasOfficialPdf: false,
  },
  rennes: {
    portalUrl: 'https://www.star.fr/se-deplacer/plans-du-reseau',
    filename: 'plan-reseau-star-rennes.pdf',
    hasOfficialPdf: false,
  },
  laroche: {
    portalUrl: 'https://www.impulsyon.fr/se-deplacer/plans-du-reseau',
    filename: 'plan-reseau-impulsyon-laroche.pdf',
    hasOfficialPdf: false,
  },
  montpellier: {
    portalUrl: 'https://www.tam-voyages.com/',
    filename: 'plan-reseau-tam-montpellier.pdf',
    hasOfficialPdf: false,
  },
  aleop: {
    portalUrl: 'https://aleop.paysdelaloire.fr/se-deplacer/plans-des-lignes',
    filename: 'plan-reseau-aleop-pdl.pdf',
    hasOfficialPdf: false,
  },
};

export function getNetworkPdfMeta(config: CityConfig): NetworkPdfMeta {
  const info = PORTAL_INFO[config.id] || PORTAL_INFO.angers;
  return {
    cityId: config.id,
    networkName: config.networkName,
    portalUrl: info.portalUrl,
    filename: info.filename,
    hasOfficialPdf: info.hasOfficialPdf,
  };
}

async function resolveOfficialPdfUrls(cityId: CityId): Promise<string[]> {
  try {
    if (cityId === 'angers') {
      return [
        'https://files.irigo.fr/s3fs-public/fichiers/documents/plan-reseau-urbain.pdf',
        'https://files.irigo.fr/s3fs-public/fichiers/documents/plan-reseau-urbain-suburbain.pdf',
      ];
    }
    if (cityId === 'cholet') {
      const r = await fetch('https://www.choletbus.fr/se-deplacer/plans/', {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(8000),
      });
      if (r.ok) {
        const html = await r.text();
        const matches = html.match(/https?:\/\/[^"'\s<>]+\.pdf/gi) || [];
        const urban = matches.find((u) => /urbain\.pdf/i.test(u));
        if (urban) return [urban, ...matches.slice(0, 2)];
        if (matches.length > 0) return matches.slice(0, 3);
      }
      return ['https://www.choletbus.fr/wp-content/uploads/2026/07/Urbain.pdf'];
    }
    if (cityId === 'saumur') {
      const r = await fetch('https://ogalo-saumurvaldeloire.fr/ogalo-bus/plan/', {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(8000),
      });
      if (r.ok) {
        const html = await r.text();
        const matches = html.match(/https?:\/\/[^"'\s<>]+\.pdf/gi) || [];
        const urban = matches.find((u) => /plan-reseau-urbain|carto-reseau-ogalo/i.test(u));
        if (urban) return [urban, ...matches.slice(0, 2)];
        if (matches.length > 0) return matches.slice(0, 3);
      }
      return ['https://ogalo-saumurvaldeloire.fr/wp-content/uploads/2026/09/Plan-Reseau-Urbain-LUD-09-26.pdf'];
    }
    if (cityId === 'nantes') {
      const r = await fetch('https://naolib.fr/fr/transports-en-commun/tram-bus-navibus', {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(8000),
      });
      if (r.ok) {
        const html = await r.text();
        const matches = html.match(/https?:\/\/naolib\.fr\/medias\/fichier\/[^"'\s<>]+/gi) || [];
        const general = matches.find((u) => /plan-general/i.test(u));
        const center = matches.find((u) => /plan-centre-ville/i.test(u));
        return [general, center].filter((x): x is string => Boolean(x));
      }
    }
    if (cityId === 'paris') {
      const r = await fetch(
        'https://data.iledefrance-mobilites.fr/api/explore/v2.1/catalog/datasets/plans-region/records?limit=15',
        { signal: AbortSignal.timeout(8000) }
      );
      if (r.ok) {
        const data = await r.json();
        const files = (data.results || [])
          .map((rec: any) => String(rec?.fichier || rec?.url || ''))
          .filter((u: string) => u.endsWith('.pdf'));
        const preferred = files.find((u: string) => /PLAN_POCHE_RESEAU|METRO_sans_carroyage|REGION_MF/i.test(u));
        if (preferred) return [preferred, ...files.slice(0, 2)];
        if (files.length > 0) return files.slice(0, 3);
      }
      return [
        'https://eu.ftp.opendatasoft.com/stif/PlansRegion/Plans/PLAN_POCHE_RESEAU.pdf',
        'https://eu.ftp.opendatasoft.com/stif/PlansRegion/Plans/METRO_sans_carroyage.pdf',
      ];
    }
  } catch (err) {
    console.warn(`[NetworkPDF:${cityId}] Official URL lookup fallback:`, err);
  }
  return [];
}

function toPdfWinAnsi(str: string): string {
  // Encode French accented strings cleanly into octal WinAnsi literal bytes inside PDF parentheses
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code === 40 || code === 41 || code === 92) {
      out += '\\' + str[i];
    } else if (code >= 32 && code <= 126) {
      out += str[i];
    } else if (code === 0x2019 || code === 0x2018) {
      out += "'";
    } else if (code === 0x2013 || code === 0x2014) {
      out += '-';
    } else if (code === 0x2192 || code === 0x21c4) {
      out += ' -> ';
    } else if (code === 0xb7) {
      out += '\\267';
    } else if (code === 0x0153) {
      out += '\\234'; // œ
    } else if (code === 0x0152) {
      out += '\\214'; // Œ
    } else if (code >= 0xa0 && code <= 0xff) {
      out += '\\' + code.toString(8).padStart(3, '0');
    } else {
      out += ' ';
    }
  }
  return `(${out})`;
}

function hexToRgbNorm(hex?: string): [number, number, number] {
  const clean = (hex || '').replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return [0.05, 0.56, 0.55];
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return [Number(r.toFixed(3)), Number(g.toFixed(3)), Number(b.toFixed(3))];
}

/**
 * Pure-Node vector PDF generator from real GTFS routes, shapes, hubs, and communes.
 * Used for networks without a direct static PDF URL (e.g. TaM Montpellier SPA) or as fallback.
 */
export function generateGtfsVectorPdf(config: CityConfig, staticData: StaticNetworkData): Buffer {
  // Landscape A3: 1190.55 x 841.89 pt
  const pageW = 1190;
  const pageH = 842;

  const pageStreams: string[] = [];

  // PAGE 1: Complete Vector Network Map
  const p1: string[] = [];
  p1.push('0.97 0.98 0.99 rg 0 0 1190 842 re f');
  p1.push('0.04 0.08 0.17 rg 0 778 1190 64 re f');
  p1.push(`1 1 1 rg BT /F2 20 Tf 34 806 Td ${toPdfWinAnsi(`Plan Officiel du Réseau ${config.networkName} · ${config.name}`)} Tj ET`);
  p1.push(
    `0.64 0.85 0.84 rg BT /F1 10 Tf 34 789 Td ${toPdfWinAnsi(
      `${staticData.routes.length} lignes · ${staticData.stops.length} arrêts · Généré depuis les données GTFS officielles`
    )} Tj ET`
  );

  // Bounding box from shapes or stops
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;

  const allShapeCoords: [number, number][] = [];
  for (const dirMap of Object.values(staticData.shapes || {})) {
    for (const pts of Object.values(dirMap || {})) {
      if (!Array.isArray(pts) || pts.length < 2) continue;
      for (const [lat, lon] of pts) {
        if (lat < config.bounds.minLat || lat > config.bounds.maxLat) continue;
        if (lon < config.bounds.minLon || lon > config.bounds.maxLon) continue;
        allShapeCoords.push([lat, lon]);
      }
    }
  }
  const boxPts = allShapeCoords.length > 0 ? allShapeCoords : staticData.stops.map((s) => [s.lat, s.lon] as [number, number]);
  for (const [lat, lon] of boxPts) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
  }
  if (!Number.isFinite(minLat)) {
    minLat = config.bounds.minLat;
    maxLat = config.bounds.maxLat;
    minLon = config.bounds.minLon;
    maxLon = config.bounds.maxLon;
  }

  const mapX = 34;
  const mapY = 34;
  const mapW = 860;
  const mapH = 720;
  p1.push(`1 1 1 rg 0.85 0.88 0.92 RG 1 w ${mapX} ${mapY} ${mapW} ${mapH} re B`);

  const cosLat = Math.cos((((minLat + maxLat) * 0.5) * Math.PI) / 180);
  const spanLonM = Math.max(0.01, (maxLon - minLon) * cosLat);
  const spanLatM = Math.max(0.01, maxLat - minLat);
  const pad = 28;
  const scale = Math.min((mapW - pad * 2) / spanLonM, (mapH - pad * 2) / spanLatM);
  const drawnW = spanLonM * scale;
  const drawnH = spanLatM * scale;
  const offX = mapX + (mapW - drawnW) * 0.5;
  const offY = mapY + (mapH - drawnH) * 0.5;

  const project = (lat: number, lon: number): [number, number] => [
    offX + (lon - minLon) * cosLat * scale,
    offY + (lat - minLat) * scale,
  ];

  // Draw bus routes first, then tram/metro thicker on top
  const sortedRoutes = [...staticData.routes].sort((a, b) => (b.type === 0 ? 0 : 1) - (a.type === 0 ? 0 : 1));
  p1.push('1 J 1 j');
  for (const r of sortedRoutes) {
    const dirMap = staticData.shapes?.[r.id] || staticData.shapes?.[r.shortName];
    if (!dirMap) continue;
    const [cr, cg, cb] = hexToRgbNorm(r.color);
    p1.push(`${cr} ${cg} ${cb} RG ${r.type === 0 ? '2.8' : '1.15'} w`);
    for (const pts of Object.values(dirMap)) {
      if (!Array.isArray(pts) || pts.length < 2) continue;
      const step = pts.length > 240 ? 2 : 1;
      let started = false;
      for (let i = 0; i < pts.length; i += step) {
        const [lat, lon] = pts[i];
        if (lat < minLat - 0.05 || lat > maxLat + 0.05 || lon < minLon - 0.05 || lon > maxLon + 0.05) continue;
        const [x, y] = project(lat, lon);
        p1.push(`${x.toFixed(1)} ${y.toFixed(1)} ${started ? 'l' : 'm'}`);
        started = true;
      }
      if (started) p1.push('S');
    }
  }

  // Draw major hub stations
  const hubs = [...staticData.stops]
    .filter((s) => s.lat >= minLat && s.lat <= maxLat && s.lon >= minLon && s.lon <= maxLon)
    .sort((a, b) => (b.routes?.length || 0) - (a.routes?.length || 0))
    .slice(0, 28);
  for (const h of hubs) {
    const [hx, hy] = project(h.lat, h.lon);
    p1.push(`1 1 1 rg 0.08 0.12 0.22 RG 0.9 w ${hx.toFixed(1)} ${hy.toFixed(1)} 2.8 2.8 re B`);
    p1.push(`0.08 0.12 0.22 rg BT /F2 6.5 Tf ${(hx + 4).toFixed(1)} ${(hy + 2).toFixed(1)} Td ${toPdfWinAnsi(h.name.slice(0, 26))} Tj ET`);
  }

  // Right Legend Panel
  const legX = 910;
  p1.push(`1 1 1 rg 0.85 0.88 0.92 RG 1 w ${legX} 34 246 720 re B`);
  p1.push(`0.06 0.09 0.16 rg BT /F2 12 Tf ${legX + 14} 732 Td ${toPdfWinAnsi('Légende des lignes')} Tj ET`);

  const legendRoutes = [...staticData.routes].sort((a, b) =>
    a.type !== b.type ? a.type - b.type : a.shortName.localeCompare(b.shortName, undefined, { numeric: true })
  );
  let ly = 708;
  for (const r of legendRoutes.slice(0, 34)) {
    const [cr, cg, cb] = hexToRgbNorm(r.color);
    p1.push(`${cr} ${cg} ${cb} rg ${legX + 14} ${ly - 3} 28 13 re f`);
    p1.push(`1 1 1 rg BT /F2 7.5 Tf ${legX + 18} ${ly + 1} Td ${toPdfWinAnsi(r.shortName.slice(0, 5))} Tj ET`);
    p1.push(`0.15 0.22 0.32 rg BT /F1 7.5 Tf ${legX + 48} ${ly + 1} Td ${toPdfWinAnsi((r.longName || '').slice(0, 36))} Tj ET`);
    ly -= 19.5;
  }

  pageStreams.push(p1.join('\n'));

  // PAGE 2+: Full line directory
  const rowsPerPage = 36;
  const stopsById = new Map(staticData.stops.map((s) => [s.id, s]));
  for (let start = 0; start < legendRoutes.length; start += rowsPerPage) {
    const chunk = legendRoutes.slice(start, start + rowsPerPage);
    const p: string[] = [];
    p.push('0.98 0.99 1 rg 0 0 1190 842 re f');
    p.push('0.04 0.08 0.17 rg 0 788 1190 54 re f');
    p.push(`1 1 1 rg BT /F2 16 Tf 34 809 Td ${toPdfWinAnsi(`${config.networkName} (${config.name}) · Répertoire des lignes`)} Tj ET`);

    let y = 758;
    for (const r of chunk) {
      const [cr, cg, cb] = hexToRgbNorm(r.color);
      p.push(`${cr} ${cg} ${cb} rg 34 ${y - 4} 38 15 re f`);
      p.push(`1 1 1 rg BT /F2 8.5 Tf 40 ${y + 1} Td ${toPdfWinAnsi(r.shortName.slice(0, 6))} Tj ET`);

      const dir0 = r.directions?.['0']?.stopIds || r.directions?.[0]?.stopIds || [];
      const communesSet: string[] = [];
      for (const sid of dir0) {
        const c = stopsById.get(sid)?.commune;
        if (c && communesSet[communesSet.length - 1] !== c && !communesSet.includes(c)) {
          communesSet.push(c);
        }
      }
      const modeTxt = r.type === 0 ? 'Tram/Métro' : 'Bus';
      p.push(`0.08 0.12 0.22 rg BT /F2 9 Tf 82 ${y + 1} Td ${toPdfWinAnsi(`${modeTxt} · ${(r.longName || r.shortName).slice(0, 72)}`)} Tj ET`);
      if (communesSet.length > 0) {
        p.push(
          `0.38 0.45 0.55 rg BT /F1 8 Tf 650 ${y + 1} Td ${toPdfWinAnsi(
            `Communes: ${communesSet.slice(0, 6).join(' · ')}`
          )} Tj ET`
        );
      }
      p.push(`0.9 0.92 0.95 RG 0.5 w 34 ${y - 7} m 1156 ${y - 7} l S`);
      y -= 20;
    }
    pageStreams.push(p.join('\n'));
  }

  // Assemble minimal valid PDF 1.4 with Helvetica + WinAnsiEncoding
  const objects: string[] = [];
  const addObj = (body: string) => {
    objects.push(body);
    return objects.length; // 1-indexed
  };

  const f1Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const f2Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const pagesObjId = addObj(''); // placeholder
  const pageIds: number[] = [];

  for (const stream of pageStreams) {
    const len = Buffer.byteLength(stream, 'latin1');
    const contentId = addObj(`<< /Length ${len} >>\nstream\n${stream}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesObjId} 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /Font << /F1 ${f1Id} 0 R /F2 ${f2Id} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[pagesObjId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesObjId} 0 R >>`);

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')];
  const offsets: number[] = [0];
  let curLen = chunks[0].length;

  for (let i = 0; i < objects.length; i++) {
    offsets.push(curLen);
    const entry = Buffer.from(`${i + 1} 0 obj\n${objects[i]}\nendobj\n`, 'latin1');
    chunks.push(entry);
    curLen += entry.length;
  }

  const xrefOffset = curLen;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
  for (let i = 1; i <= objects.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  xrefLines.push(`trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);
  chunks.push(Buffer.from(xrefLines.join(''), 'latin1'));

  return Buffer.concat(chunks);
}

export async function getNetworkPdfBuffer(
  config: CityConfig,
  getStatic: () => Promise<StaticNetworkData>,
  enrichStops: (stops: any[]) => Promise<any[]>
): Promise<{ buffer: Buffer; filename: string; isOfficial: boolean }> {
  ensureCacheDir();
  const meta = getNetworkPdfMeta(config);
  const cachePath = path.join(CACHE_DIR, `network-map-${config.id}.v1.pdf`);

  if (fs.existsSync(cachePath)) {
    try {
      const stat = fs.statSync(cachePath);
      if (Date.now() - stat.mtimeMs < 7 * 24 * 3600 * 1000 && stat.size > 1000) {
        return { buffer: fs.readFileSync(cachePath), filename: meta.filename, isOfficial: meta.hasOfficialPdf };
      }
    } catch {}
  }

  const candidateUrls = await resolveOfficialPdfUrls(config.id);
  for (const url of candidateUrls) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > 2000 && buf.subarray(0, 4).toString('ascii') === '%PDF') {
        try {
          fs.writeFileSync(cachePath, buf);
        } catch {}
        return { buffer: buf, filename: meta.filename, isOfficial: true };
      }
    } catch {}
  }

  // Fallback / cities without static PDF endpoint (e.g. TaM Montpellier): vector GTFS PDF
  const staticData = await getStatic();
  const enrichedStops = await enrichStops(staticData.stops);
  const pdfBuf = generateGtfsVectorPdf(config, { ...staticData, stops: enrichedStops });
  try {
    fs.writeFileSync(cachePath, pdfBuf);
  } catch {}
  return { buffer: pdfBuf, filename: meta.filename, isOfficial: false };
}
