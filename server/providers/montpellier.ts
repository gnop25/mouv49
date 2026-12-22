import { createStandardCityProvider } from './gtfsRt';
import { CityConfig } from './types';

export const MONTPELLIER_CONFIG: CityConfig = {
  id: 'montpellier',
  name: 'Montpellier',
  networkName: 'TaM',
  region: 'Occitanie',
  center: [3.8767, 43.6108],
  bounds: { minLat: 43.42, maxLat: 43.82, minLon: 3.58, maxLon: 4.18 },
  hasLiveVehiclePositions: true,
};

async function fetchMontpellierShapes(): Promise<Record<string, Record<string, [number, number][]>>> {
  const out: Record<string, Record<string, [number, number][]>> = {};
  const urls = [
    'https://data.montpellier3m.fr/sites/default/files/ressources/MMM_MMM_LigneTram.json',
    'https://data.montpellier3m.fr/sites/default/files/ressources/MMM_MMM_BusLigne.json',
  ];

  const responses = await Promise.allSettled(
    urls.map((u) => fetch(u, { signal: AbortSignal.timeout(12000) }).then((r) => (r.ok ? r.json() : null)))
  );

  for (const r of responses) {
    if (r.status !== 'fulfilled' || !r.value?.features) continue;
    for (const feat of r.value.features) {
      const props = feat.properties || {};
      const key = String(props.num_commercial || props.num_exploitation || '').trim();
      if (!key) continue;
      const baseDir = String(props.sens || '').toLowerCase().includes('retour') ? '1' : '0';
      const geom = feat.geometry;
      const lineSegments: number[][][] = [];
      if (geom?.type === 'LineString' && Array.isArray(geom.coordinates)) {
        lineSegments.push(geom.coordinates);
      } else if (geom?.type === 'MultiLineString' && Array.isArray(geom.coordinates)) {
        for (const seg of geom.coordinates) {
          if (Array.isArray(seg) && seg.length >= 2) lineSegments.push(seg);
        }
      }
      if (lineSegments.length === 0) continue;
      if (!out[key]) out[key] = {};

      for (const segCoords of lineSegments) {
        if (segCoords.length < 2) continue;
        const converted: [number, number][] = segCoords.map(([lon, lat]) => [
          Number(lat.toFixed(5)),
          Number(lon.toFixed(5)),
        ]);
        if (!out[key][baseDir]) {
          out[key][baseDir] = converted;
        } else {
          let branchIdx = 1;
          while (out[key][`${baseDir}_b${branchIdx}`]) branchIdx++;
          out[key][`${baseDir}_b${branchIdx}`] = converted;
        }
      }
    }
  }
  return out;
}

export const montpellierProvider = createStandardCityProvider(
  MONTPELLIER_CONFIG,
  {
    zipUrl: 'https://gtfsproxy.e-tam.fr/COMMON/GTFS.zip',
    agencyName: 'TaM (Montpellier Méditerranée Métropole)',
    agencyUrl: 'https://www.tam-voyages.com/',
    customShapeFetcher: fetchMontpellierShapes,
  },
  {
    vehiclePositionsUrl: 'https://gtfsproxy.e-tam.fr/COMMON/VehiclePosition.pb',
    tripUpdatesUrl: 'https://gtfsproxy.e-tam.fr/COMMON/TripUpdate.pb',
    alertsUrl: 'https://gtfsproxy.e-tam.fr/COMMON/Alert.pb',
  }
);
