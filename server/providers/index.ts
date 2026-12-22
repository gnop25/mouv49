import { aleopProvider } from './aleop';
import { angersProvider } from './angers';
import { choletProvider } from './cholet';
import { larocheProvider } from './laroche';
import { lemansProvider } from './lemans';
import { montpellierProvider } from './montpellier';
import { nantesProvider } from './nantes';
import { parisProvider } from './paris';
import { rennesProvider } from './rennes';
import { saumurProvider } from './saumur';
import { CityId, CityProvider } from './types';

export const CITY_PROVIDERS: Record<CityId, CityProvider> = {
  angers: angersProvider,
  saumur: saumurProvider,
  cholet: choletProvider,
  nantes: nantesProvider,
  lemans: lemansProvider,
  rennes: rennesProvider,
  laroche: larocheProvider,
  paris: parisProvider,
  montpellier: montpellierProvider,
  aleop: aleopProvider,
};

export function resolveCityId(raw?: unknown): CityId {
  const s = String(raw || 'angers').toLowerCase().trim();
  if (s in CITY_PROVIDERS) return s as CityId;
  return 'angers';
}

export function getCityProvider(rawCity?: unknown): CityProvider {
  return CITY_PROVIDERS[resolveCityId(rawCity)];
}

export const ALL_CITY_CONFIGS = Object.values(CITY_PROVIDERS).map((p) => p.config);
