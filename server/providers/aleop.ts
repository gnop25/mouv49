import { createStandardCityProvider } from './gtfsRt';
import { CityConfig } from './types';

export const ALEOP_CONFIG: CityConfig = {
  id: 'aleop',
  name: 'Aléop',
  networkName: 'Aléop',
  region: 'Pays de la Loire',
  center: [-0.85, 47.25],
  bounds: { minLat: 46.2, maxLat: 48.6, minLon: -2.6, maxLon: 1.0 },
  hasLiveVehiclePositions: true,
};

export const aleopProvider = createStandardCityProvider(
  ALEOP_CONFIG,
  {
    zipUrl: 'https://donnees.paysdelaloire.fr/data/pdl.zip',
    agencyName: 'Aléop (Région Pays de la Loire)',
    agencyUrl: 'https://aleop.paysdelaloire.fr/',
  },
  {
    vehiclePositionsUrl: 'https://proxy.transport.data.gouv.fr/resource/aleop-pdl-gtfs-rt-vehicle-position',
    tripUpdatesUrl: 'https://proxy.transport.data.gouv.fr/resource/aleop-pdl-gtfs-rt-trip-update',
    alertsUrl: 'https://proxy.transport.data.gouv.fr/resource/aleop-pdl-gtfs-rt-alerts',
  }
);
