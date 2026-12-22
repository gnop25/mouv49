export type CityFeedAuth = 'none' | 'requestor_ref' | 'api_key';
export type CityFeedStatusLabel =
  | 'Temps réel'
  | 'Horaires statiques'
  | 'Temps réel indisponible'
  | 'Clé API requise';

export type FeedTransitMode = 'Bus' | 'Tram' | 'Métro' | 'Car';

export interface CityFeedConfig {
  id: string;
  label: string;
  cityName: string;
  networkName: string;
  displayRegion: string;
  country: string;
  region: string;
  tier: 'free' | 'pro';
  enabled: boolean;
  hasRealtime: boolean;
  auth: CityFeedAuth;
  requestorRef: string | null;
  notes: string;
  gtfsStaticUrl: string | null;
  gtfsRtVehiclesUrl: string | null;
  gtfsRtTripsUrl: string | null;
  gtfsRtAlertsUrl: string | null;
  siriUrl: string | null;
  sourcePage: string | null;
  requiresPrivateApiKey: boolean;
  statusLabel: CityFeedStatusLabel;
  center: [number, number];
  modes: FeedTransitMode[];
  hasLocalProvider: boolean;
}

export const CITY_FEED_ID_ALIASES: Record<string, string> = {
  laroche: 'larochesuryon',
  'brest-bibus': 'brest',
  'le-havre': 'lehavre',
  'les-sables-d-olonne-oleane': 'sablesdolonne',
  'saint-etienne': 'saintetienne',
  'saint-nazaire-stran': 'saintnazaire',
  'mulhouse-solea': 'mulhouse',
  'laval-tul': 'laval',
  'vannes-kiceo': 'vannes',
};

export const FEEDS_BY_CITY: Record<string, CityFeedConfig> = {
  "angers": {
    "id": "angers",
    "label": "Angers (Irigo)",
    "cityName": "Angers",
    "networkName": "Irigo",
    "displayRegion": "Maine-et-Loire",
    "country": "FR",
    "region": "metropole",
    "tier": "free",
    "enabled": true,
    "hasRealtime": true,
    "auth": "requestor_ref",
    "requestorRef": "opendata",
    "notes": "GTFS-RT sans authentification ; RequestorRef requis uniquement pour SIRI.",
    "gtfsStaticUrl": "https://chouette.enroute.mobi/api/v1/datas/Irigo/gtfs.zip",
    "gtfsRtVehiclesUrl": "https://ara-api.enroute.mobi/irigo/gtfs/vehicle-positions",
    "gtfsRtTripsUrl": "https://ara-api.enroute.mobi/irigo/gtfs/trip-updates",
    "gtfsRtAlertsUrl": "https://notify.ratpdev.com/api/networks/RD%20ANGERS/alerts/gtfsrt",
    "siriUrl": "https://ara-api.enroute.mobi/irigo/siri",
    "sourcePage": "https://transport.data.gouv.fr/datasets/angers-loire-metropole-reseau-irigo-gtfs-gtfs-rt-siri",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel",
    "center": [
      -0.5526,
      47.4716
    ],
    "modes": [
      "Tram",
      "Bus"
    ],
    "hasLocalProvider": true
  },
  "montpellier": {
    "id": "montpellier",
    "label": "Montpellier (TaM)",
    "cityName": "Montpellier",
    "networkName": "TaM",
    "displayRegion": "Hérault",
    "country": "FR",
    "region": "metropole",
    "tier": "free",
    "enabled": true,
    "hasRealtime": true,
    "auth": "none",
    "requestorRef": null,
    "notes": "Flux 'COMMON' = urbain + suburbain réunis.",
    "gtfsStaticUrl": "https://gtfsproxy.e-tam.fr/COMMON/GTFS.zip",
    "gtfsRtVehiclesUrl": "https://gtfsproxy.e-tam.fr/COMMON/VehiclePosition.pb",
    "gtfsRtTripsUrl": "https://gtfsproxy.e-tam.fr/COMMON/TripUpdate.pb",
    "gtfsRtAlertsUrl": "https://gtfsproxy.e-tam.fr/COMMON/Alert.pb",
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/offre-de-transport-tam-en-temps-reel-gtfs-rt-urbain-et-suburbain",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel",
    "center": [
      3.8767,
      43.6108
    ],
    "modes": [
      "Tram",
      "Bus"
    ],
    "hasLocalProvider": true
  },
  "nantes": {
    "id": "nantes",
    "label": "Nantes (Naolib)",
    "cityName": "Nantes",
    "networkName": "Naolib",
    "displayRegion": "Loire-Atlantique",
    "country": "FR",
    "region": "metropole",
    "tier": "free",
    "enabled": true,
    "hasRealtime": false,
    "auth": "requestor_ref",
    "requestorRef": "opendata",
    "notes": "VehiclePositions non publié. Alternative SIRI Lite : https://api.okina.fr/gateway/sem/realtime/siri?api-key=transportdatagouv (clé incluse dans l'URL). GTFS-RT via proxy transport.data.gouv.fr.",
    "gtfsStaticUrl": "https://data.nantesmetropole.fr/explore/dataset/244400404_transports_commun_naolib_nantes_metropole_gtfs/files/0cc0469a72de54ee045cb66d1a21de9e/download/",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": "https://proxy.transport.data.gouv.fr/resource/naolib-nantes-gtfs-rt-trip-update",
    "gtfsRtAlertsUrl": "https://proxy.transport.data.gouv.fr/resource/naolib-nantes-gtfs-rt-alerts",
    "siriUrl": "https://api.okina.fr/gateway/sem/realtime/anshar/services",
    "sourcePage": "https://transport.data.gouv.fr/datasets/reseau-de-transports-collectifs-naolib",
    "requiresPrivateApiKey": false,
    "statusLabel": "Horaires statiques",
    "center": [
      -1.5536,
      47.2184
    ],
    "modes": [
      "Tram",
      "Bus"
    ],
    "hasLocalProvider": true
  },
  "lemans": {
    "id": "lemans",
    "label": "Le Mans (SETRAM)",
    "cityName": "Le Mans",
    "networkName": "SETRAM",
    "displayRegion": "Sarthe",
    "country": "FR",
    "region": "metropole",
    "tier": "free",
    "enabled": true,
    "hasRealtime": true,
    "auth": "api_key",
    "requestorRef": null,
    "notes": "Clé publique Mecatran incluse dans l'URL. GTFS Flex (TAD) séparé : type=gtfs_setram_flex.",
    "gtfsStaticUrl": "https://eur.mecatran.com/utw/ws/gtfsfeed/static/lemans?apiKey=73334a124f3a1654141d6979113106450f291d15&type=gtfs_setram_urbsco",
    "gtfsRtVehiclesUrl": "https://proxy.transport.data.gouv.fr/resource/setram-lemans-gtfs-rt-vehicle-position",
    "gtfsRtTripsUrl": "https://eur.mecatran.com/utw/ws/gtfsfeed/realtime/lemans?apiKey=73334a124f3a1654141d6979113106450f291d15",
    "gtfsRtAlertsUrl": "https://proxy.transport.data.gouv.fr/resource/setram-lemans-gtfs-rt-service-alert",
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/gtfs-du-reseau-des-transports-bus-et-tramway-setram-circulant-sur-le-territoire-le-mans-metropole",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel",
    "center": [
      0.1996,
      48.0061
    ],
    "modes": [
      "Tram",
      "Bus"
    ],
    "hasLocalProvider": true
  },
  "rennes": {
    "id": "rennes",
    "label": "Rennes (STAR)",
    "cityName": "Rennes",
    "networkName": "STAR",
    "displayRegion": "Ille-et-Vilaine",
    "country": "FR",
    "region": "metropole",
    "tier": "free",
    "enabled": true,
    "hasRealtime": true,
    "auth": "none",
    "requestorRef": null,
    "notes": "GTFS 'à venir' parfois publié : GTFS_STAR_BUS_METRO_A_VENIR.zip. GTFS-RT via proxy transport.data.gouv.fr.",
    "gtfsStaticUrl": "https://eu.ftp.opendatasoft.com/star/gtfs/GTFS_STAR_BUS_METRO_EN_COURS.zip",
    "gtfsRtVehiclesUrl": "https://proxy.transport.data.gouv.fr/resource/star-rennes-integration-gtfs-rt-vehicle-position",
    "gtfsRtTripsUrl": "https://proxy.transport.data.gouv.fr/resource/star-rennes-integration-gtfs-rt-trip-update",
    "gtfsRtAlertsUrl": "https://proxy.transport.data.gouv.fr/resource/star-rennes-integration-gtfs-rt-alerts",
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/versions-des-horaires-theoriques-des-lignes-de-bus-et-de-metro-du-reseau-star-dans-les-formats-gtfs-et-netex-ainsi-que-les-urls-dacces-au-gtfs-rt-1",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel",
    "center": [
      -1.6778,
      48.1173
    ],
    "modes": [
      "Métro",
      "Bus"
    ],
    "hasLocalProvider": true
  },
  "cholet": {
    "id": "cholet",
    "label": "Cholet (Choletbus)",
    "cityName": "Cholet",
    "networkName": "Choletbus",
    "displayRegion": "Maine-et-Loire",
    "country": "FR",
    "region": "metropole",
    "tier": "free",
    "enabled": true,
    "hasRealtime": false,
    "auth": "api_key",
    "requestorRef": null,
    "notes": "VehiclePositions non publié. Clé publique Mecatran incluse dans l'URL. L'URL du GTFS statique est horodatée (change à chaque mise à jour).",
    "gtfsStaticUrl": "https://static.data.gouv.fr/resources/horaires-theoriques-reseau-choletbus/20261116-090022/gtfs.zip",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": "https://app.mecatran.com/utw/ws/gtfsfeed/realtime/choletbus?apiKey=0b0f0b6035007b7f1243311973401c294e6a0143",
    "gtfsRtAlertsUrl": "https://app.mecatran.com/utw/ws/gtfsfeed/alerts/choletbus?apiKey=0b0f0b6035007b7f1243311973401c294e6a0143",
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/horaires-theoriques-reseau-choletbus",
    "requiresPrivateApiKey": false,
    "statusLabel": "Horaires statiques",
    "center": [
      -0.8794,
      47.0601
    ],
    "modes": [
      "Bus"
    ],
    "hasLocalProvider": true
  },
  "saumur": {
    "id": "saumur",
    "label": "Saumur (Ogalo)",
    "cityName": "Saumur",
    "networkName": "Ogalo",
    "displayRegion": "Maine-et-Loire",
    "country": "FR",
    "region": "metropole",
    "tier": "free",
    "enabled": true,
    "hasRealtime": false,
    "auth": "none",
    "requestorRef": null,
    "notes": "Pas de temps réel publié.",
    "gtfsStaticUrl": "https://mobi-iti-pdl.okina.fr/static/mobiiti_saumur_val_de_loire/gtfs_imported-id_saumur.zip",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": null,
    "gtfsRtAlertsUrl": null,
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/lignes-arrets-et-horaires-theorique-du-reseau-de-transport-gtfs-netex-saumur-val-de-loire-agglomeration",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel indisponible",
    "center": [
      -0.0769,
      47.26
    ],
    "modes": [
      "Bus"
    ],
    "hasLocalProvider": true
  },
  "larochesuryon": {
    "id": "larochesuryon",
    "label": "La Roche-sur-Yon (Impulsyon)",
    "cityName": "La Roche-sur-Yon",
    "networkName": "Impulsyon",
    "displayRegion": "Vendée",
    "country": "FR",
    "region": "metropole",
    "tier": "free",
    "enabled": true,
    "hasRealtime": false,
    "auth": "none",
    "requestorRef": null,
    "notes": "Temps réel limité aux alertes (ServiceAlerts).",
    "gtfsStaticUrl": "https://s3.eu-west-1.amazonaws.com/files.orchestra.ratpdev.com/networks/impulsyon/exports/medias.zip",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": null,
    "gtfsRtAlertsUrl": "https://proxy.transport.data.gouv.fr/resource/la-roche-sur-yon-ct-gtfs-rt-alerts",
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/reseau-de-transport-impulsyon-a-la-roche-sur-yon",
    "requiresPrivateApiKey": false,
    "statusLabel": "Horaires statiques",
    "center": [
      -1.4264,
      46.6705
    ],
    "modes": [
      "Bus"
    ],
    "hasLocalProvider": true
  },
  "paris": {
    "id": "paris",
    "label": "Paris (IDFM)",
    "cityName": "Paris",
    "networkName": "IDFM / RATP",
    "displayRegion": "Île-de-France",
    "country": "FR",
    "region": "metropole",
    "tier": "free",
    "enabled": true,
    "hasRealtime": false,
    "auth": "api_key",
    "requestorRef": null,
    "notes": "Pas de GTFS-RT. SIRI Lite via PRIM : clé gratuite (compte PRIM) à passer dans le header 'apikey'. Autres endpoints : /marketplace/stop-monitoring et /marketplace/general-message. Quotas PRIM applicables.",
    "gtfsStaticUrl": "https://eu.ftp.opendatasoft.com/stif/GTFS/IDFM-gtfs.zip",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": null,
    "gtfsRtAlertsUrl": null,
    "siriUrl": "https://prim.iledefrance-mobilites.fr/marketplace/estimated-timetable",
    "sourcePage": "https://transport.data.gouv.fr/datasets/reseau-urbain-et-interurbain-dile-de-france-mobilites",
    "requiresPrivateApiKey": true,
    "statusLabel": "Clé API requise",
    "center": [
      2.3488,
      48.8534
    ],
    "modes": [
      "Tram",
      "Bus",
      "Métro"
    ],
    "hasLocalProvider": true
  },
  "aleop": {
    "id": "aleop",
    "label": "Aléop (Pays de la Loire)",
    "cityName": "Aléop",
    "networkName": "Cars régionaux",
    "displayRegion": "Pays de la Loire",
    "country": "FR",
    "region": "metropole",
    "tier": "free",
    "enabled": true,
    "hasRealtime": true,
    "auth": "requestor_ref",
    "requestorRef": "opendata",
    "notes": "SIRI publié sur la fiche agrégat régionale Destinéo (arrets-horaires-et-circuits-des-lignes-de-transports-en-commun-en-pays-de-la-loire-gtfs-destineo-reseaux-aom-aleop-1). GTFS Flex TAD sur fiche séparée.",
    "gtfsStaticUrl": "https://donnees.paysdelaloire.fr/data/pdl.zip",
    "gtfsRtVehiclesUrl": "https://proxy.transport.data.gouv.fr/resource/aleop-pdl-gtfs-rt-vehicle-position",
    "gtfsRtTripsUrl": "https://proxy.transport.data.gouv.fr/resource/aleop-pdl-gtfs-rt-trip-update",
    "gtfsRtAlertsUrl": "https://proxy.transport.data.gouv.fr/resource/aleop-pdl-gtfs-rt-alerts",
    "siriUrl": "https://api.okina.fr/gateway/pdl/realtime/anshar/ws/services",
    "sourcePage": "https://transport.data.gouv.fr/datasets/arrets-horaires-et-circuits-des-lignes-de-transports-aleop-1",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel",
    "center": [
      -0.85,
      47.25
    ],
    "modes": [
      "Car"
    ],
    "hasLocalProvider": true
  },
  "amiens": {
    "id": "amiens",
    "label": "Amiens (Ametis)",
    "cityName": "Amiens",
    "networkName": "Ametis",
    "displayRegion": "Hauts-de-France",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": true,
    "auth": "none",
    "requestorRef": null,
    "notes": "URLs GTFS horodatées. Le GTFS-RT est aligné sur le GTFS 'pour être utilisé avec le GTFS-RT' : https://static.data.gouv.fr/resources/ametis/5bc8b7dc-0d4e-48e7-b2ec-eccfe3702c19/20261216-124852/ametis-v1-2026-12-16.zip. Lignes scolaires : flux Zenbus séparé.",
    "gtfsStaticUrl": "https://static.data.gouv.fr/resources/ametis/571e3014-066d-4bd6-9f73-fb8065c928c6/20261214-130947/fusion-gtfs-cus.zip",
    "gtfsRtVehiclesUrl": "https://proxy.transport.data.gouv.fr/resource/ametis-amiens-gtfs-rt-vehicle-position",
    "gtfsRtTripsUrl": "https://proxy.transport.data.gouv.fr/resource/ametis-amiens-gtfs-rt-trip-update",
    "gtfsRtAlertsUrl": "https://proxy.transport.data.gouv.fr/resource/ametis-amiens-gtfs-rt-alerts",
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/ametis",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel",
    "center": [
      2.2958,
      49.8941
    ],
    "modes": [
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "besancon": {
    "id": "besancon",
    "label": "Besançon (Ginko)",
    "cityName": "Besançon",
    "networkName": "Ginko",
    "displayRegion": "Bourgogne-Franche-Comté",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": false,
    "hasRealtime": false,
    "auth": "api_key",
    "requestorRef": null,
    "notes": "Pas de GTFS-RT. SIRI nécessite une clé Ginko gratuite.",
    "gtfsStaticUrl": "https://api.ginko.voyage/gtfs-ginko.zip",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": null,
    "gtfsRtAlertsUrl": null,
    "siriUrl": "https://api.ginko.voyage/Siri/Siri.do",
    "sourcePage": "https://transport.data.gouv.fr/datasets/gtfs-et-siri-du-reseau-ginko-besancon-lignes-urbaines-et-periurbaines",
    "requiresPrivateApiKey": true,
    "statusLabel": "Clé API requise",
    "center": [
      6.0241,
      47.2378
    ],
    "modes": [
      "Tram",
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "bordeaux": {
    "id": "bordeaux",
    "label": "Bordeaux (TBM)",
    "cityName": "Bordeaux",
    "networkName": "TBM",
    "displayRegion": "Nouvelle-Aquitaine",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": true,
    "auth": "api_key",
    "requestorRef": null,
    "notes": "Clé publique 'opendata-bordeaux-metropole-flux-gtfs-rt' incluse dans l'URL (apiKey / AccountKey). SIRI Lite : ajouter MonitoringRef (ex. bordeaux:StopPoint:BP:5173:LOC) ; autres endpoints estimated-timetable.json, general-message.json, lines-discovery.json, stoppoints-discovery.json.",
    "gtfsStaticUrl": "https://bdx.mecatran.com/utw/ws/gtfsfeed/static/bordeaux?apiKey=opendata-bordeaux-metropole-flux-gtfs-rt",
    "gtfsRtVehiclesUrl": "https://bdx.mecatran.com/utw/ws/gtfsfeed/vehicles/bordeaux?apiKey=opendata-bordeaux-metropole-flux-gtfs-rt",
    "gtfsRtTripsUrl": "https://bdx.mecatran.com/utw/ws/gtfsfeed/realtime/bordeaux?apiKey=opendata-bordeaux-metropole-flux-gtfs-rt",
    "gtfsRtAlertsUrl": "https://bdx.mecatran.com/utw/ws/gtfsfeed/alerts/bordeaux?apiKey=opendata-bordeaux-metropole-flux-gtfs-rt",
    "siriUrl": "https://bdx.mecatran.com/utw/ws/siri/2.0/bordeaux/stop-monitoring.json?AccountKey=opendata-bordeaux-metropole-flux-gtfs-rt",
    "sourcePage": "https://transport.data.gouv.fr/datasets/offres-de-services-bus-tram-et-scolaire-au-format-gtfs-netex-gtfs-rt-siri-lite",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel",
    "center": [
      -0.5792,
      44.8378
    ],
    "modes": [
      "Tram",
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "brest": {
    "id": "brest",
    "label": "Brest (Bibus)",
    "cityName": "Brest",
    "networkName": "Bibus",
    "displayRegion": "Bretagne",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": true,
    "auth": "requestor_ref",
    "requestorRef": "opendata",
    "notes": "GTFS-RT via proxy transport.data.gouv.fr (sans auth) ; RequestorRef requis pour SIRI uniquement.",
    "gtfsStaticUrl": "https://s3.eu-west-1.amazonaws.com/files.orchestra.ratpdev.com/networks/bibus/exports/medias.zip",
    "gtfsRtVehiclesUrl": "https://proxy.transport.data.gouv.fr/resource/bibus-brest-gtfs-rt-vehicle-position",
    "gtfsRtTripsUrl": "https://proxy.transport.data.gouv.fr/resource/bibus-brest-gtfs-rt-trip-update",
    "gtfsRtAlertsUrl": "https://proxy.transport.data.gouv.fr/resource/bibus-brest-gtfs-rt-alerts",
    "siriUrl": "https://ara-api.enroute.mobi/bibus/siri",
    "sourcePage": "https://transport.data.gouv.fr/datasets/horaires-theoriques-et-temps-reel-des-bus-et-tramways-circulant-sur-le-territoire-de-brest-metropole",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel",
    "center": [
      -4.4861,
      48.3904
    ],
    "modes": [
      "Tram",
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "caen": {
    "id": "caen",
    "label": "Caen (Twisto)",
    "cityName": "Caen",
    "networkName": "Twisto",
    "displayRegion": "Normandie",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": false,
    "auth": "none",
    "requestorRef": null,
    "notes": "Pas de GTFS-RT dédié sur la fiche Twisto. SIRI limité à 1 requête / 10 min. GTFS-RT régional Atoumod (Normandie) disponible : https://proxy.transport.data.gouv.fr/resource/atoumod-gtfs-rt-vehicle-position et https://proxy.transport.data.gouv.fr/resource/atoumod-gtfs-rt-trip-update.",
    "gtfsStaticUrl": "https://twisto-caen.opendatasoft.com/api/v2/catalog/datasets/fichier-gtfs-du-reseau-twisto/alternative_exports/gtfs_twisto_zip",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": null,
    "gtfsRtAlertsUrl": null,
    "siriUrl": "https://api.okina.fr/gateway/cae/realtime/anshar/ws/services",
    "sourcePage": "https://transport.data.gouv.fr/datasets/caen-la-mer-reseau-twisto-gtfs-siri-3",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel indisponible",
    "center": [
      -0.3707,
      49.1829
    ],
    "modes": [
      "Tram",
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "clermont": {
    "id": "clermont",
    "label": "Clermont-Ferrand (T2C)",
    "cityName": "Clermont-Ferrand",
    "networkName": "T2C",
    "displayRegion": "Auvergne-Rhône-Alpes",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": false,
    "auth": "none",
    "requestorRef": null,
    "notes": "Un seul flux GTFS-RT publié (TripUpdates uniquement).",
    "gtfsStaticUrl": "https://opendata.clermontmetropole.eu/api/explore/v2.1/catalog/datasets/gtfs-smtc/alternative_exports/gtfs/",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": "https://proxy.transport.data.gouv.fr/resource/t2c-clermont-gtfs-rt-trip-update",
    "gtfsRtAlertsUrl": null,
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/syndicat-mixte-des-transports-en-commun-de-lagglomeration-clermontoise-smtc-ac-reseau-t2c-gtfs-gtfs-rt",
    "requiresPrivateApiKey": false,
    "statusLabel": "Horaires statiques",
    "center": [
      3.087,
      45.7772
    ],
    "modes": [
      "Tram",
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "dijon": {
    "id": "dijon",
    "label": "Dijon (Divia)",
    "cityName": "Dijon",
    "networkName": "Divia",
    "displayRegion": "Bourgogne-Franche-Comté",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": true,
    "auth": "none",
    "requestorRef": null,
    "notes": "Pas de ServiceAlerts. URL du GTFS horodatée (change à chaque mise à jour).",
    "gtfsStaticUrl": "https://static.data.gouv.fr/resources/gtfs-diviamobilites/e0dbd217-15cd-4e28-9459-211a27511a34/20261221-091920/gtfs-diviamobilites-current.zip",
    "gtfsRtVehiclesUrl": "https://proxy.transport.data.gouv.fr/resource/divia-dijon-gtfs-rt-vehicle-position",
    "gtfsRtTripsUrl": "https://proxy.transport.data.gouv.fr/resource/divia-dijon-gtfs-rt-trip-update",
    "gtfsRtAlertsUrl": null,
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/gtfs-diviamobilites",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel",
    "center": [
      5.0415,
      47.322
    ],
    "modes": [
      "Tram",
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "grenoble": {
    "id": "grenoble",
    "label": "Grenoble (M Tag)",
    "cityName": "Grenoble",
    "networkName": "M Tag",
    "displayRegion": "Auvergne-Rhône-Alpes",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": false,
    "auth": "none",
    "requestorRef": null,
    "notes": "Flux TripUpdates signalé indisponible sur transport.data.gouv.fr (non décodable lors du test). Pas de VehiclePositions ni Alerts.",
    "gtfsStaticUrl": "https://data.mobilites-m.fr/api/gtfs/SEM",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": "https://data.metromobilite.fr/api/gtfs-rt/GAM/trip-update",
    "gtfsRtAlertsUrl": null,
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/horaires-theoriques-du-reseau-tag",
    "requiresPrivateApiKey": false,
    "statusLabel": "Horaires statiques",
    "center": [
      5.7245,
      45.1885
    ],
    "modes": [
      "Tram",
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "laval": {
    "id": "laval",
    "label": "Laval (TUL)",
    "cityName": "Laval",
    "networkName": "TUL",
    "displayRegion": "Pays de la Loire",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": false,
    "auth": "none",
    "requestorRef": null,
    "notes": "Pas de temps réel publié.",
    "gtfsStaticUrl": "https://s3.eu-west-1.amazonaws.com/files.orchestra.ratpdev.com/networks/rd-laval/exports/pan.zip",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": null,
    "gtfsRtAlertsUrl": null,
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/offre-de-transport-du-reseau-de-laval-agglomeration-gtfs",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel indisponible",
    "center": [
      -0.7679,
      48.0692
    ],
    "modes": [
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "lehavre": {
    "id": "lehavre",
    "label": "Le Havre (LiA)",
    "cityName": "Le Havre",
    "networkName": "LiA",
    "displayRegion": "Normandie",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": true,
    "auth": "requestor_ref",
    "requestorRef": "opendata",
    "notes": "SIRI SOAP (WSDL) ; documentation : https://opendata.siri.transports-lia.fr/Documentation.html. GTFS-RT sans auth.",
    "gtfsStaticUrl": "https://opendata.transports-lia.fr/gtfs/GTFS.zip",
    "gtfsRtVehiclesUrl": "https://opendata.transports-lia.fr/gtfs-rt/VehiclePosition.pb",
    "gtfsRtTripsUrl": "https://opendata.transports-lia.fr/gtfs-rt/TripUpdate.pb",
    "gtfsRtAlertsUrl": "https://opendata.transports-lia.fr/gtfs-rt/Alert.pb",
    "siriUrl": "https://opendata.transports-lia.fr/api?wsdl",
    "sourcePage": "https://transport.data.gouv.fr/datasets/reseau-de-transport-en-commun-lia-gtfs-siri",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel",
    "center": [
      0.1079,
      49.4944
    ],
    "modes": [
      "Tram",
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "sablesdolonne": {
    "id": "sablesdolonne",
    "label": "Les Sables-d'Olonne (Oléane)",
    "cityName": "Les Sables-d'Olonne",
    "networkName": "Oléane",
    "displayRegion": "Pays de la Loire",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": false,
    "auth": "none",
    "requestorRef": null,
    "notes": "Pas de temps réel publié.",
    "gtfsStaticUrl": "https://mobi-iti-pdl.okina.fr/static/mobiiti_les_sables_d_olonne/gtfs_imported-id_oleane.zip",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": null,
    "gtfsRtAlertsUrl": null,
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/lignes-arrets-et-horaires-theorique-du-reseau-de-transport-gtfs-et-netex-les-sables-dolonne-agglomeration",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel indisponible",
    "center": [
      -1.7833,
      46.4972
    ],
    "modes": [
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "lille": {
    "id": "lille",
    "label": "Lille (Ilévia)",
    "cityName": "Lille",
    "networkName": "Ilévia",
    "displayRegion": "Hauts-de-France",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": false,
    "auth": "none",
    "requestorRef": null,
    "notes": "Flux GTFS-RT unique ne contenant que des TripUpdates (vérifié). SIRI SM via proxy transport.data.gouv.fr.",
    "gtfsStaticUrl": "https://media.ilevia.fr/opendata/gtfs.zip",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": "https://proxy.transport.data.gouv.fr/resource/ilevia-lille-gtfs-rt",
    "gtfsRtAlertsUrl": null,
    "siriUrl": "https://proxy.transport.data.gouv.fr/resource/ilevia-lille-siri-sm",
    "sourcePage": "https://transport.data.gouv.fr/datasets/ilevia-localisation-des-arrets-bus-metro-et-tram-gtfs",
    "requiresPrivateApiKey": false,
    "statusLabel": "Horaires statiques",
    "center": [
      3.0573,
      50.6292
    ],
    "modes": [
      "Métro",
      "Tram",
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "limoges": {
    "id": "limoges",
    "label": "Limoges (TCL, ex-STCL)",
    "cityName": "Limoges",
    "networkName": "TCL (ex-STCL)",
    "displayRegion": "Nouvelle-Aquitaine",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": false,
    "auth": "none",
    "requestorRef": null,
    "notes": "Pas de temps réel publié. GTFS diffusé via la plateforme régionale NA Mobilités (Pigma).",
    "gtfsStaticUrl": "https://www.pigma.org/public/opendata/nouvelle_aquitaine_mobilites/publication/ca_limoges_metropole-aggregated-gtfs.zip",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": null,
    "gtfsRtAlertsUrl": null,
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/arrets-horaires-et-parcours-theoriques-des-reseaux-naq-lim-nva-m-1",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel indisponible",
    "center": [
      1.2611,
      45.8336
    ],
    "modes": [
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "lyon": {
    "id": "lyon",
    "label": "Lyon (TCL)",
    "cityName": "Lyon",
    "networkName": "TCL",
    "displayRegion": "Auvergne-Rhône-Alpes",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": false,
    "hasRealtime": false,
    "auth": "api_key",
    "requestorRef": null,
    "notes": "GTFS officiel (https://download.data.grandlyon.com/.../GTFS_TCL.ZIP) indisponible. SIRI Lite nécessite un compte Grand Lyon gratuit (authentification HTTP). Autres endpoints : vehicle-monitoring.json, situation-exchange.json. Pas de GTFS-RT.",
    "gtfsStaticUrl": null,
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": null,
    "gtfsRtAlertsUrl": null,
    "siriUrl": "https://data.grandlyon.com/siri-lite/2.0/estimated-timetables.json",
    "sourcePage": "https://transport.data.gouv.fr/datasets/horaires-theoriques-du-reseau-transports-en-commun-lyonnais",
    "requiresPrivateApiKey": true,
    "statusLabel": "Clé API requise",
    "center": [
      4.8357,
      45.764
    ],
    "modes": [
      "Métro",
      "Tram",
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "marseille": {
    "id": "marseille",
    "label": "Marseille (RTM)",
    "cityName": "Marseille",
    "networkName": "RTM",
    "displayRegion": "Provence-Alpes-Côte d'Azur",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": false,
    "auth": "requestor_ref",
    "requestorRef": "open-data",
    "notes": "Fiche commune Métropole Aix-Marseille-Provence. Alertes GTFS-RT à l'échelle de la métropole (tous réseaux). Clé publique Mecatran incluse dans l'URL GTFS.",
    "gtfsStaticUrl": "https://app.mecatran.com/utw/ws/gtfsfeed/static/mamp-rtm?apiKey=16421b08630a7d065c6d250051780f484b673659",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": null,
    "gtfsRtAlertsUrl": "https://api-mobilite.rbgl.fr/api/v1/mamp/getServiceAlerts",
    "siriUrl": "https://siri.lametropolemobilite.fr/RTM",
    "sourcePage": "https://transport.data.gouv.fr/datasets/reseaux-de-transports-en-commun-de-la-metropole-daix-marseille-provence-et-des-bouches-du-rhone",
    "requiresPrivateApiKey": false,
    "statusLabel": "Horaires statiques",
    "center": [
      5.3698,
      43.2965
    ],
    "modes": [
      "Métro",
      "Tram",
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "metz": {
    "id": "metz",
    "label": "Metz (Le Met')",
    "cityName": "Metz",
    "networkName": "Le Met'",
    "displayRegion": "Grand Est",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": false,
    "auth": "none",
    "requestorRef": null,
    "notes": "Flux GTFS-RT en panne (indisponibles sur transport.data.gouv.fr). Alternative JSON non-standard : https://lb-metz-api.realbus.fr/opendata/vehicles.",
    "gtfsStaticUrl": "https://data.lemet.fr/documents/LEMET-gtfs.zip",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": null,
    "gtfsRtAlertsUrl": null,
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/fichiers-gtfs-eurometropole-de-metz",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel indisponible",
    "center": [
      6.1757,
      49.1193
    ],
    "modes": [
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "mulhouse": {
    "id": "mulhouse",
    "label": "Mulhouse (Soléa)",
    "cityName": "Mulhouse",
    "networkName": "Soléa",
    "displayRegion": "Grand Est",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": false,
    "auth": "none",
    "requestorRef": null,
    "notes": "Pas de VehiclePositions (flux principal = TripUpdates uniquement). GTFS alternatif avec tram-train : https://eu.ftp.opendatasoft.com/mulhouse/TRANSPORT_GTFS/SOLEA.GTFS_current.zip.",
    "gtfsStaticUrl": "https://api.grandest2.cityway.fr/exs/GTFS?Key=OPENDATA&OperatorCode=SITRAM",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": "https://proxy.transport.data.gouv.fr/resource/solea-mulhouse-gtfs-rt",
    "gtfsRtAlertsUrl": "https://proxy.transport.data.gouv.fr/resource/solea-mulhouse-gtfs-rt-service-alert",
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/fr-200052264-t0014-0000-1",
    "requiresPrivateApiKey": false,
    "statusLabel": "Horaires statiques",
    "center": [
      7.3359,
      47.7508
    ],
    "modes": [
      "Tram",
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "nancy": {
    "id": "nancy",
    "label": "Nancy (Stan)",
    "cityName": "Nancy",
    "networkName": "Stan",
    "displayRegion": "Grand Est",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": false,
    "auth": "none",
    "requestorRef": null,
    "notes": "TripUpdates uniquement.",
    "gtfsStaticUrl": "https://api.grandest2.cityway.fr/exs/GTFS?Key=OPENDATA&OperatorCode=STAN",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": "https://proxy.transport.data.gouv.fr/resource/fluo-stan-nancy-gtfs-rt-trip-update",
    "gtfsRtAlertsUrl": null,
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/fr-200052264-t0034-0000-1",
    "requiresPrivateApiKey": false,
    "statusLabel": "Horaires statiques",
    "center": [
      6.1844,
      48.6921
    ],
    "modes": [
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "nice": {
    "id": "nice",
    "label": "Nice (Lignes d'Azur)",
    "cityName": "Nice",
    "networkName": "Lignes d'Azur",
    "displayRegion": "Provence-Alpes-Côte d'Azur",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": true,
    "auth": "requestor_ref",
    "requestorRef": "open-data",
    "notes": "Pas de ServiceAlerts GTFS-RT. RequestorRef requis pour SIRI uniquement.",
    "gtfsStaticUrl": "https://chouette.enroute.mobi/api/v1/datas/OpendataRLA/gtfs.zip",
    "gtfsRtVehiclesUrl": "https://ara-api.enroute.mobi/rla/gtfs/vehicle-positions",
    "gtfsRtTripsUrl": "https://ara-api.enroute.mobi/rla/gtfs/trip-updates",
    "gtfsRtAlertsUrl": null,
    "siriUrl": "https://ara-api.enroute.mobi/rla/siri",
    "sourcePage": "https://transport.data.gouv.fr/datasets/donnees-statiques-et-dynamiques-du-reseau-de-transport-lignes-dazur",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel",
    "center": [
      7.262,
      43.7102
    ],
    "modes": [
      "Tram",
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "orleans": {
    "id": "orleans",
    "label": "Orléans (TAO)",
    "cityName": "Orléans",
    "networkName": "TAO",
    "displayRegion": "Centre-Val de Loire",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": false,
    "auth": "none",
    "requestorRef": null,
    "notes": "TripUpdates uniquement. GTFS Flex TAD sur fiche séparée.",
    "gtfsStaticUrl": "https://chouette.enroute.mobi/api/v1/datas/keolis_orleans/gtfs.zip",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": "https://ara-api.enroute.mobi/tao/gtfs/trip-updates",
    "gtfsRtAlertsUrl": null,
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/gtfs-netex-et-gtfs-rt-reseau-tao-orleans-metropole",
    "requiresPrivateApiKey": false,
    "statusLabel": "Horaires statiques",
    "center": [
      1.9093,
      47.9029
    ],
    "modes": [
      "Tram",
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "pau": {
    "id": "pau",
    "label": "Pau (Idelis)",
    "cityName": "Pau",
    "networkName": "Idelis",
    "displayRegion": "Nouvelle-Aquitaine",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": false,
    "auth": "none",
    "requestorRef": null,
    "notes": "Pas de GTFS-RT. SIRI (service SOAP .svc) ; modalités d'accès non précisées sur la fiche. Réseau scolaire Scolaris sur fiche séparée.",
    "gtfsStaticUrl": "https://opendata.idelis.fr/?file=GTFS_MultiRoutes/Data.GTFS.zip",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": null,
    "gtfsRtAlertsUrl": null,
    "siriUrl": "https://api.idelis.fr/siri.svc",
    "sourcePage": "https://transport.data.gouv.fr/datasets/fichier-des-donnees-theoriques-du-reseau-idelis-au-format-gtfs",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel indisponible",
    "center": [
      -0.3708,
      43.2951
    ],
    "modes": [
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "perpignan": {
    "id": "perpignan",
    "label": "Perpignan (Sankéo)",
    "cityName": "Perpignan",
    "networkName": "Sankéo",
    "displayRegion": "Occitanie",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": true,
    "auth": "api_key",
    "requestorRef": null,
    "notes": "Clé publique Mecatran incluse dans l'URL (GTFS + TripUpdates, lignes régulières et scolaires). VehiclePositions fourni par un tiers (mybusfinder.fr), non officiel. Pas d'alertes.",
    "gtfsStaticUrl": "https://eur.mecatran.com/utw/ws/gtfsfeed/static/perpignan?apiKey=612f606b5e3b0a3e6e1f441a2c4a050f6a345b55",
    "gtfsRtVehiclesUrl": "https://mybusfinder.fr/gtfsrt/sankeo/vehicle_positions.pb",
    "gtfsRtTripsUrl": "https://eur.mecatran.com/utw/ws/gtfsfeed/realtime/perpignan?apiKey=612f606b5e3b0a3e6e1f441a2c4a050f6a345b55",
    "gtfsRtAlertsUrl": null,
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/gtfs-sankeo",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel",
    "center": [
      2.8954,
      42.6887
    ],
    "modes": [
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "poitiers": {
    "id": "poitiers",
    "label": "Poitiers (Vitalis)",
    "cityName": "Poitiers",
    "networkName": "Vitalis",
    "displayRegion": "Nouvelle-Aquitaine",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": false,
    "auth": "none",
    "requestorRef": null,
    "notes": "Flux GTFS-RT unique (.pbf) ne contenant que des TripUpdates (vérifié).",
    "gtfsStaticUrl": "https://data.grandpoitiers.fr/data-fair/api/v1/datasets/offre-de-transport-du-reseau-vitalis/metadata-attachments/gtfs.zip",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": "https://data.grandpoitiers.fr/data-fair/api/v1/datasets/offre-de-transport-du-reseau-vitalis/metadata-attachments/poitiers.pbf",
    "gtfsRtAlertsUrl": null,
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/mobilite-offre-de-transport-du-reseau-bus-gtfs-gtfs-rt",
    "requiresPrivateApiKey": false,
    "statusLabel": "Horaires statiques",
    "center": [
      0.3404,
      46.5802
    ],
    "modes": [
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "reims": {
    "id": "reims",
    "label": "Reims (Grand Reims Mobilités)",
    "cityName": "Reims",
    "networkName": "Grand Reims Mobilités",
    "displayRegion": "Grand Est",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": false,
    "auth": "none",
    "requestorRef": null,
    "notes": "Flux GTFS-RT unique ne contenant que des TripUpdates (vérifié).",
    "gtfsStaticUrl": "https://api.grandest2.cityway.fr/exs/GTFS?Key=OPENDATA&OperatorCode=REI",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": "https://proxy.transport.data.gouv.fr/resource/fluo-citura-reims-gtfs-rt",
    "gtfsRtAlertsUrl": null,
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/offre-de-transport-du-reseau-grand-reims-mobilites-communaute-urbaine-du-grand-reims",
    "requiresPrivateApiKey": false,
    "statusLabel": "Horaires statiques",
    "center": [
      4.0317,
      49.2583
    ],
    "modes": [
      "Tram",
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "rouen": {
    "id": "rouen",
    "label": "Rouen (Astuce)",
    "cityName": "Rouen",
    "networkName": "Astuce",
    "displayRegion": "Normandie",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": true,
    "auth": "none",
    "requestorRef": null,
    "notes": "RT Vehicles/Trips = exploitant TCAR uniquement. Autres exploitants : TripUpdates provider=TNI et provider=TAE ; Vehicles provider=TNI (endpoint 'vehicule-tc-tr'). Alertes = réseau Astuce entier.",
    "gtfsStaticUrl": "https://api.mrn.cityway.fr/dataflow/offre-tc/download?provider=ASTUCE&dataFormat=gtfs&dataProfil=ASTUCE",
    "gtfsRtVehiclesUrl": "https://api.mrn.cityway.fr/dataflow/vehicle-tc-tr/download?provider=TCAR&dataFormat=gtfs-rt",
    "gtfsRtTripsUrl": "https://api.mrn.cityway.fr/dataflow/horaire-tc-tr/download?provider=TCAR&dataFormat=gtfs-rt",
    "gtfsRtAlertsUrl": "https://api.mrn.cityway.fr/dataflow/info-transport/download?provider=ASTUCE&dataFormat=gtfs-rt",
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/donnees-statiques-et-temps-reel-du-reseau-astuce-metropole-rouen-normandie",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel",
    "center": [
      1.0993,
      49.4432
    ],
    "modes": [
      "Tram",
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "saintetienne": {
    "id": "saintetienne",
    "label": "Saint-Étienne (STAS)",
    "cityName": "Saint-Étienne",
    "networkName": "STAS",
    "displayRegion": "Auvergne-Rhône-Alpes",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": false,
    "auth": "none",
    "requestorRef": null,
    "notes": "Flux GTFS-RT unique ne contenant que des TripUpdates (vérifié). L'URL GTFS est un endpoint .aspx qui renvoie le zip.",
    "gtfsStaticUrl": "https://bus-prod.saint-etienne-metropole.fr/Public/stas/api/gtfs.aspx",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": "https://bus-prod.saint-etienne-metropole.fr/Public/stas/api/horraires_tc/GTFS-RT.pb",
    "gtfsRtAlertsUrl": null,
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/horaires-du-reseau-stas",
    "requiresPrivateApiKey": false,
    "statusLabel": "Horaires statiques",
    "center": [
      4.3872,
      45.4397
    ],
    "modes": [
      "Tram",
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "saintnazaire": {
    "id": "saintnazaire",
    "label": "Saint-Nazaire (Ycéo, ex-STRAN)",
    "cityName": "Saint-Nazaire",
    "networkName": "Ycéo (ex-STRAN)",
    "displayRegion": "Pays de la Loire",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": false,
    "auth": "api_key",
    "requestorRef": null,
    "notes": "Pas de temps réel publié. Clé publique Mecatran incluse dans l'URL GTFS.",
    "gtfsStaticUrl": "https://app.mecatran.com/utw/ws/gtfsfeed/static/stran-merge?apiKey=2e6071036d276153761f0c090b4a45420e047612",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": null,
    "gtfsRtAlertsUrl": null,
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/yceo-arrets-horaires-et-lignes-urbaines-et-scolaires-gtfs-1",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel indisponible",
    "center": [
      -2.2138,
      47.2735
    ],
    "modes": [
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "strasbourg": {
    "id": "strasbourg",
    "label": "Strasbourg (CTS)",
    "cityName": "Strasbourg",
    "networkName": "CTS",
    "displayRegion": "Grand Est",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": false,
    "hasRealtime": false,
    "auth": "api_key",
    "requestorRef": null,
    "notes": "Pas de GTFS-RT. SIRI Lite nécessite une clé CTS gratuite. Autres endpoints : stop-monitoring, general-message, lines-discovery, stoppoints-discovery.",
    "gtfsStaticUrl": "https://opendata.cts-strasbourg.eu/google_transit.zip",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": null,
    "gtfsRtAlertsUrl": null,
    "siriUrl": "https://api.cts-strasbourg.eu/v1/siri/2.0/estimated-timetable",
    "sourcePage": "https://transport.data.gouv.fr/datasets/donnees-theoriques-gtfs-et-temps-reel-siri-lite-du-reseau-cts",
    "requiresPrivateApiKey": true,
    "statusLabel": "Clé API requise",
    "center": [
      7.7521,
      48.5734
    ],
    "modes": [
      "Tram",
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "toulon": {
    "id": "toulon",
    "label": "Toulon (Mistral)",
    "cityName": "Toulon",
    "networkName": "Mistral",
    "displayRegion": "Provence-Alpes-Côte d'Azur",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": true,
    "auth": "requestor_ref",
    "requestorRef": "OPENDATA",
    "notes": "URL GTFS horodatée (GTFS + Fares v2), change à chaque mise à jour. RequestorRef requis pour SIRI uniquement.",
    "gtfsStaticUrl": "https://static.data.gouv.fr/resources/reseau-de-transport-urbain-de-la-metropole-toulon-provence-mediterranee/b0789d9e-5077-4124-b6b2-773353ada8cf/20261203-154330/gtfs-farev2-03122026.zip",
    "gtfsRtVehiclesUrl": "https://feed-rdtpm-toulon.ratpdev.com/VehiclePosition/GTFS-RT",
    "gtfsRtTripsUrl": "https://feed-rdtpm-toulon.ratpdev.com/TripUpdate/GTFS-RT",
    "gtfsRtAlertsUrl": "https://notify.ratpdev.com/api/networks/RD%20TPM/alerts/gtfsrt",
    "siriUrl": "https://saes.ratpdev.com/rdtpm",
    "sourcePage": "https://transport.data.gouv.fr/datasets/reseau-de-transport-urbain-de-la-metropole-toulon-provence-mediterranee",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel",
    "center": [
      5.928,
      43.1242
    ],
    "modes": [
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "toulouse": {
    "id": "toulouse",
    "label": "Toulouse (Tisséo)",
    "cityName": "Toulouse",
    "networkName": "Tisséo",
    "displayRegion": "Occitanie",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": false,
    "auth": "none",
    "requestorRef": null,
    "notes": "Flux GTFS-RT combiné unique (https://api.tisseo.fr/opendata/gtfsrt/GtfsRt.pb) retiré des champs RT car HTTP 502 lors du test du 22/12/2026 ; filtrer par entité après décodage une fois rétabli.",
    "gtfsStaticUrl": "https://data.toulouse-metropole.fr/explore/dataset/tisseo-gtfs/files/fc1dda89077cf37e4f7521760e0ef4e9/download/",
    "gtfsRtVehiclesUrl": null,
    "gtfsRtTripsUrl": null,
    "gtfsRtAlertsUrl": null,
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/tisseo-reseau-transport-urbain-toulousain",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel indisponible",
    "center": [
      1.4442,
      43.6047
    ],
    "modes": [
      "Métro",
      "Tram",
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "tours": {
    "id": "tours",
    "label": "Tours (Fil Bleu)",
    "cityName": "Tours",
    "networkName": "Fil Bleu",
    "displayRegion": "Centre-Val de Loire",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": true,
    "auth": "none",
    "requestorRef": null,
    "notes": "",
    "gtfsStaticUrl": "https://data.tours-metropole.fr/api/v2/catalog/datasets/horaires-temps-reel-gtfsrt-reseau-filbleu-tmvl/alternative_exports/filbleu_gtfszip",
    "gtfsRtVehiclesUrl": "https://data.filbleu.fr/ws-tr/gtfs-rt/opendata/vehicle-positions",
    "gtfsRtTripsUrl": "https://data.filbleu.fr/ws-tr/gtfs-rt/opendata/trip-updates",
    "gtfsRtAlertsUrl": "https://data.filbleu.fr/ws-tr/gtfs-rt/opendata/service-alerts",
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/fil-bleu-syndicat-des-mobilites-gtfs-gtfs-rt",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel",
    "center": [
      0.6848,
      47.3941
    ],
    "modes": [
      "Tram",
      "Bus"
    ],
    "hasLocalProvider": false
  },
  "vannes": {
    "id": "vannes",
    "label": "Vannes (Kicéo)",
    "cityName": "Vannes",
    "networkName": "Kicéo",
    "displayRegion": "Bretagne",
    "country": "FR",
    "region": "metropole",
    "tier": "pro",
    "enabled": true,
    "hasRealtime": true,
    "auth": "none",
    "requestorRef": null,
    "notes": "URL GTFS horodatée. Flux global combiné aussi disponible : https://proxy.transport.data.gouv.fr/resource/kiceo-vannes-gtfs-rt.",
    "gtfsStaticUrl": "https://static.data.gouv.fr/resources/reseau-urbain-kiceo/565533c0-64ae-44d6-9dfa-169be5b805c6/20261218-164145/gtfs-20261218-173805-kiceo.zip",
    "gtfsRtVehiclesUrl": "https://proxy.transport.data.gouv.fr/resource/kiceo-vannes-gtfs-rt-vehicle-position",
    "gtfsRtTripsUrl": "https://proxy.transport.data.gouv.fr/resource/kiceo-vannes-gtfs-rt-trip-update",
    "gtfsRtAlertsUrl": "https://proxy.transport.data.gouv.fr/resource/kiceo-vannes-gtfs-rt-service-alert",
    "siriUrl": null,
    "sourcePage": "https://transport.data.gouv.fr/datasets/reseau-urbain-kiceo",
    "requiresPrivateApiKey": false,
    "statusLabel": "Temps réel",
    "center": [
      -2.7599,
      47.6582
    ],
    "modes": [
      "Bus"
    ],
    "hasLocalProvider": false
  }
};

export const FEEDS_LIST: CityFeedConfig[] = Object.values(FEEDS_BY_CITY);

export function resolveFeedConfig(id?: string | null): CityFeedConfig | null {
  if (!id) return null;
  const key = id.trim().toLowerCase();
  const canonical = CITY_FEED_ID_ALIASES[key] || key;
  return FEEDS_BY_CITY[canonical] || null;
}

export function getCanonicalCityProviderId(id?: string | null): string {
  const key = String(id || 'angers').trim().toLowerCase();
  if (key === 'larochesuryon') return 'laroche';
  return key;
}
