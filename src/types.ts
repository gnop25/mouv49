export type RouteCategory =
  | 'all'
  | 'tram'
  | 'majeure'
  | 'circulaire'
  | 'proximite'
  | 'express'
  | 'suburbaine'
  | 'flex_navette'
  | 'sco'
  | 'scolaire';

export interface RouteDirection {
  directionId: number;
  headsign: string;
  stopIds: string[];
}

export interface RouteItem {
  id: string;
  shortName: string;
  longName: string;
  type: number; // 0 = Tramway, 3 = Bus
  color: string;
  textColor: string;
  category: RouteCategory;
  directions?: Record<string, RouteDirection>;
}

export interface StopRouteRef {
  id: string;
  shortName: string;
  color: string;
  textColor: string;
  type: number;
  category?: RouteCategory;
}

export interface StopItem {
  id: string;
  code: string;
  name: string;
  lat: number;
  lon: number;
  wheelchair: number;
  commune?: string;
  routes: StopRouteRef[];
}

export type CityId =
  | 'angers'
  | 'saumur'
  | 'cholet'
  | 'nantes'
  | 'lemans'
  | 'rennes'
  | 'laroche'
  | 'paris'
  | 'montpellier'
  | 'aleop';
export type ThemeMode = 'auto' | 'light' | 'dark';

export interface RealtimeVehicle {
  id: string;
  vehicleId: string;
  routeId: string;
  routeShortName: string;
  routeLongName: string;
  routeColor: string;
  routeTextColor: string;
  routeType: number;
  category: RouteCategory;
  tripId: string;
  shapeId?: string;
  directionId: number;
  headsign: string;
  latitude: number;
  longitude: number;
  bearing: number;
  speed: number | null; // km/h
  currentStopId: string;
  currentStopName: string;
  currentStatus: string;
  timestamp: number;
  delaySeconds: number;
  delayMinutes: number;
  delayStatus: 'on_time' | 'delayed' | 'early';
  nextStopId: string;
  nextStopName: string;
  nextStopTime: number | null;
  // Confidence indicator: Live GPS ping vs historical trend vs theoretical schedule
  isLiveGps?: boolean;
  isTheoretical?: boolean;
  dataSource?: 'live_gps' | 'historical_trend' | 'theoretical';
  confidenceLevel?: 'high' | 'estimated';
}

export interface StopDeparture {
  tripId: string;
  vehicleId?: string;
  routeId: string;
  routeShortName: string;
  routeLongName: string;
  routeColor: string;
  routeTextColor: string;
  routeType: number;
  category: RouteCategory;
  directionId: number;
  headsign: string;
  scheduledTime: number;
  expectedTime: number;
  delaySeconds: number;
  delayMinutes: number;
  waitMinutes: number;
  isRealtime: boolean;
}

export interface StopLiveDetails {
  stop: StopItem;
  departures: StopDeparture[];
}

export interface CategoryInfo {
  id: RouteCategory;
  label: string;
  count: number;
  description?: string;
}

export interface NetworkStatus {
  network: string;
  status: string;
  activeVehicles: number;
  tramsOnline: number;
  busesOnline: number;
  timestamp: number;
  cartageneUrl: string;
  message: string;
}

export interface ItineraryStopPoint {
  id: string;
  name: string;
  lat: number;
  lon: number;
  code?: string;
}

export interface ItineraryLeg {
  type: 'walk' | 'transit';
  mode?: 'tram' | 'bus';
  routeId?: string;
  routeShortName?: string;
  routeLongName?: string;
  routeColor?: string;
  routeTextColor?: string;
  fromStopName: string;
  fromCoords: [number, number];
  toStopName: string;
  toCoords: [number, number];
  durationMinutes: number;
  distanceMeters?: number;
  numStops?: number;
  stops?: string[];
  pathStops?: ItineraryStopPoint[];
  departureTime?: string;
  arrivalTime?: string;
  pathCoords?: [number, number][];
}

export interface TrafficHistoryPoint {
  timestamp: number;
  timeLabel: string;
  total: number;
  tram: number;
  majeure: number;
  circulaire: number;
  proximite: number;
  express: number;
  suburbaine: number;
  scolaire: number;
  onTimePercent: number;
  delayedCount: number;
}

export interface TrafficDashboardData {
  history: TrafficHistoryPoint[];
  current: TrafficHistoryPoint;
  categoryBreakdown: { category: RouteCategory; label: string; count: number; color: string }[];
  topLines: { shortName: string; color: string; count: number; punctuality: number }[];
  networkPunctuality: { onTime: number; delayed: number; early: number; rate?: number };
}

export interface LineScreenStop {
  id: string;
  name: string;
  code: string;
  lat: number;
  lon: number;
  isCurrentOrNext: boolean;
  isPassed: boolean;
  transferRoutes: StopRouteRef[];
}

export interface LineScreenData {
  route: RouteItem;
  directionId: number;
  destinationHeadsign: string;
  stops: LineScreenStop[];
  currentStopIndex: number;
  currentStop: LineScreenStop | null;
  nextStop: LineScreenStop | null;
  vehiclesOnLine: RealtimeVehicle[];
  selectedVehicle: RealtimeVehicle | null;
}

export interface ItineraryResult {
  id: string;
  departureTime: string;
  arrivalTime: string;
  totalDurationMinutes: number;
  walkDurationMinutes: number;
  transfersCount: number;
  legs: ItineraryLeg[];
  primaryRoute?: {
    shortName: string;
    color: string;
    textColor: string;
    type: number;
  };
  nextDepartures?: {
    time: string;
    waitMinutes: number;
    isRealtime: boolean;
  }[];
}

export interface PinnedPlace {
  id: string;
  name: string;
  lat: number;
  lon: number;
  color?: string;
  icon?: string;
  createdAt: number;
}

export interface AlertRouteRef {
  id: string;
  shortName: string;
  longName?: string;
  color: string;
  textColor: string;
  type: number;
}

export interface NetworkAlert {
  id: string;
  header: string;
  description: string;
  cause: string;
  causeLabel?: string;
  effect: string;
  effectLabel?: string;
  url?: string;
  routes: AlertRouteRef[];
  severity: 'critical' | 'warning' | 'info';
  start?: number;
  end?: number;
}

export interface UserFavorite {
  id: string;
  type: 'trip' | 'stop' | 'route';
  title: string;
  subtitle?: string;
  from?: string;
  to?: string;
  stopId?: string;
  stopName?: string;
  routeId?: string;
  routeShortName?: string;
  color?: string;
  createdAt: number;
}

