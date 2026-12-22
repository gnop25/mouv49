import { createStandardCityProvider } from './gtfsRt';
import { CityConfig } from './types';

export const CHOLET_CONFIG: CityConfig = {
  id: 'cholet',
  name: 'Cholet',
  networkName: 'Choletbus',
  region: 'Maine-et-Loire',
  center: [-0.8794, 47.0601],
  bounds: { minLat: 46.92, maxLat: 47.22, minLon: -1.1, maxLon: -0.65 },
  hasLiveVehiclePositions: false,
};

export const choletProvider = createStandardCityProvider(
  CHOLET_CONFIG,
  {
    zipUrl: 'https://static.data.gouv.fr/resources/horaires-theoriques-reseau-choletbus/20261116-090022/gtfs.zip',
    agencyName: 'Choletbus (Agglomération du Choletais)',
    agencyUrl: 'https://www.choletbus.fr/',
  },
  {
    tripUpdatesUrl: 'https://app.mecatran.com/utw/ws/gtfsfeed/realtime/choletbus?apiKey=0b0f0b6035007b7f1243311973401c294e6a0143',
    alertsUrl: 'https://app.mecatran.com/utw/ws/gtfsfeed/alerts/choletbus?apiKey=0b0f0b6035007b7f1243311973401c294e6a0143',
  }
);
