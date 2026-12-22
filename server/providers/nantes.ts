import { createStandardCityProvider } from './gtfsRt';
import { CityConfig } from './types';

export const NANTES_CONFIG: CityConfig = {
  id: 'nantes',
  name: 'Nantes',
  networkName: 'Naolib',
  region: 'Loire-Atlantique',
  center: [-1.5536, 47.2184],
  bounds: { minLat: 47.02, maxLat: 47.42, minLon: -1.88, maxLon: -1.25 },
  hasLiveVehiclePositions: false,
};

export const nantesProvider = createStandardCityProvider(
  NANTES_CONFIG,
  {
    zipUrl: 'https://data.nantesmetropole.fr/explore/dataset/244400404_transports_commun_naolib_nantes_metropole_gtfs/files/0cc0469a72de54ee045cb66d1a21de9e/download/',
    agencyName: 'Naolib (Nantes Métropole)',
    agencyUrl: 'https://naolib.fr/',
  },
  {
    tripUpdatesUrl: 'https://proxy.transport.data.gouv.fr/resource/naolib-nantes-gtfs-rt-trip-update',
    alertsUrl: 'https://proxy.transport.data.gouv.fr/resource/naolib-nantes-gtfs-rt-alerts',
  }
);
