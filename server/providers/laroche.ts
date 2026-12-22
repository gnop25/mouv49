import { createStandardCityProvider } from './gtfsRt';
import { CityConfig } from './types';

export const LAROCHE_CONFIG: CityConfig = {
  id: 'laroche',
  name: 'La Roche-sur-Yon',
  networkName: 'Impulsyon',
  region: 'Vendée',
  center: [-1.4264, 46.6705],
  bounds: { minLat: 46.52, maxLat: 46.82, minLon: -1.65, maxLon: -1.2 },
  hasLiveVehiclePositions: false,
};

export const larocheProvider = createStandardCityProvider(
  LAROCHE_CONFIG,
  {
    zipUrl: 'https://s3.eu-west-1.amazonaws.com/files.orchestra.ratpdev.com/networks/impulsyon/exports/medias.zip',
    agencyName: 'Impulsyon (La Roche-sur-Yon Agglomération)',
    agencyUrl: 'https://www.impulsyon.fr/',
  },
  {
    // Served as valid GTFS-RT protobuf despite wrong content-type header on proxy
    alertsUrl: 'https://proxy.transport.data.gouv.fr/resource/la-roche-sur-yon-ct-gtfs-rt-alerts',
  }
);
