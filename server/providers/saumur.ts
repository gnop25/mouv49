import { createStandardCityProvider } from './gtfsRt';
import { CityConfig } from './types';

export const SAUMUR_CONFIG: CityConfig = {
  id: 'saumur',
  name: 'Saumur',
  networkName: 'Ogalo',
  region: 'Maine-et-Loire',
  center: [-0.0769, 47.26],
  bounds: { minLat: 47.12, maxLat: 47.4, minLon: -0.35, maxLon: 0.15 },
  hasLiveVehiclePositions: false,
};

export const saumurProvider = createStandardCityProvider(
  SAUMUR_CONFIG,
  {
    zipUrl: 'https://mobi-iti-pdl.okina.fr/static/mobiiti_saumur_val_de_loire/gtfs_imported-id_saumur.zip',
    agencyName: 'Ogalo (Saumur Val de Loire)',
    agencyUrl: 'https://www.ogalo-saumur.fr/',
  },
  {}
);
