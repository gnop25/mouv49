import { createStandardCityProvider } from './gtfsRt';
import { CityConfig } from './types';

export const RENNES_CONFIG: CityConfig = {
  id: 'rennes',
  name: 'Rennes',
  networkName: 'STAR',
  region: 'Ille-et-Vilaine',
  center: [-1.6778, 48.1173],
  bounds: { minLat: 47.92, maxLat: 48.32, minLon: -1.96, maxLon: -1.35 },
  hasLiveVehiclePositions: true,
};

export const rennesProvider = createStandardCityProvider(
  RENNES_CONFIG,
  {
    zipUrl: 'https://eu.ftp.opendatasoft.com/star/gtfs/GTFS_STAR_BUS_METRO_EN_COURS.zip',
    agencyName: 'STAR (Rennes Métropole)',
    agencyUrl: 'https://www.star.fr/',
  },
  {
    vehiclePositionsUrl: 'https://proxy.transport.data.gouv.fr/resource/star-rennes-integration-gtfs-rt-vehicle-position',
    tripUpdatesUrl: 'https://proxy.transport.data.gouv.fr/resource/star-rennes-integration-gtfs-rt-trip-update',
    alertsUrl: 'https://proxy.transport.data.gouv.fr/resource/star-rennes-integration-gtfs-rt-alerts',
  }
);
