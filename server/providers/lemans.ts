import { createStandardCityProvider } from './gtfsRt';
import { CityConfig } from './types';

export const LEMANS_CONFIG: CityConfig = {
  id: 'lemans',
  name: 'Le Mans',
  networkName: 'SETRAM',
  region: 'Sarthe',
  center: [0.1996, 48.0061],
  bounds: { minLat: 47.82, maxLat: 48.18, minLon: -0.05, maxLon: 0.45 },
  hasLiveVehiclePositions: true,
};

export const lemansProvider = createStandardCityProvider(
  LEMANS_CONFIG,
  {
    zipUrl: 'https://eur.mecatran.com/utw/ws/gtfsfeed/static/lemans?apiKey=73334a124f3a1654141d6979113106450f291d15&type=gtfs_setram_urbsco',
    agencyName: 'SETRAM (Le Mans Métropole)',
    agencyUrl: 'https://www.setram.fr/',
  },
  {
    vehiclePositionsUrl: 'https://proxy.transport.data.gouv.fr/resource/setram-lemans-gtfs-rt-vehicle-position',
    tripUpdatesUrl: 'https://eur.mecatran.com/utw/ws/gtfsfeed/realtime/lemans?apiKey=73334a124f3a1654141d6979113106450f291d15',
    alertsUrl: 'https://proxy.transport.data.gouv.fr/resource/setram-lemans-gtfs-rt-service-alert',
  }
);
