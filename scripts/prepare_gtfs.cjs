const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const readline = require('readline');

console.log('--- STARTING GTFS DATA PREPARATION ---');

const zipPath = path.resolve(__dirname, '../public/assets/aistudio/gtfs_f8f7be4e.zip');
const outDir = path.resolve(__dirname, '../src/data');
if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}

// 1. Parse routes.txt
console.log('Parsing routes.txt...');
const routesRaw = execSync(`unzip -p "${zipPath}" routes.txt`).toString('utf8');
const routeLines = routesRaw.split('\n').filter(l => l.trim().length > 0);
const routeHeader = routeLines[0].split(',').map(s => s.trim());

const routeIdIdx = routeHeader.indexOf('route_id');
const routeShortNameIdx = routeHeader.indexOf('route_short_name');
const routeLongNameIdx = routeHeader.indexOf('route_long_name');
const routeTypeIdx = routeHeader.indexOf('route_type');
const routeColorIdx = routeHeader.indexOf('route_color');
const routeTextColorIdx = routeHeader.indexOf('route_text_color');

const routesMap = new Map();

function classifyRoute(shortName, routeType) {
  if (routeType === '0' || ['A', 'B', 'C'].includes(shortName)) {
    return 'tram';
  }
  if (['1', '2', '3', '4'].includes(shortName)) {
    return 'majeure';
  }
  if (shortName === '5') {
    return 'circulaire';
  }
  if (['6', '7', '8', '9', '10', '11', '12'].includes(shortName)) {
    return 'proximite';
  }
  if (/^E\d+$/.test(shortName)) {
    return 'express';
  }
  if (/^3[0-9]$|^4[0-2]$/.test(shortName)) {
    return 'suburbaine';
  }
  if (/^N[1-9]$|^Nav/i.test(shortName) || shortName.toLowerCase().includes('flex')) {
    return 'flex_navette';
  }
  if (shortName === 'SCO') {
    return 'sco';
  }
  return 'scolaire';
}

for (let i = 1; i < routeLines.length; i++) {
  const line = routeLines[i];
  // Simple CSV split handling quotes if any
  const parts = line.split(',');
  if (parts.length < 4) continue;
  const routeId = parts[routeIdIdx].trim();
  const shortName = parts[routeShortNameIdx].trim();
  const longName = parts[routeLongNameIdx] ? parts[routeLongNameIdx].trim() : '';
  const routeType = parts[routeTypeIdx] ? parts[routeTypeIdx].trim() : '3';
  let color = parts[routeColorIdx] ? parts[routeColorIdx].trim() : '008E8C';
  let textColor = parts[routeTextColorIdx] ? parts[routeTextColorIdx].trim() : 'FFFFFF';

  if (!color.startsWith('#')) color = '#' + color;
  if (!textColor.startsWith('#')) textColor = '#' + textColor;

  const category = classifyRoute(shortName, routeType);

  routesMap.set(routeId, {
    id: routeId,
    shortName,
    longName,
    type: parseInt(routeType, 10),
    color,
    textColor,
    category,
    directions: {}
  });
}

console.log(`Loaded ${routesMap.size} routes.`);

// 2. Parse stops.txt
console.log('Parsing stops.txt...');
const stopsRaw = execSync(`unzip -p "${zipPath}" stops.txt`).toString('utf8');
const stopLines = stopsRaw.split('\n').filter(l => l.trim().length > 0);
const stopHeader = stopLines[0].split(',').map(s => s.trim());

const stopIdIdx = stopHeader.indexOf('stop_id');
const stopCodeIdx = stopHeader.indexOf('stop_code');
const stopNameIdx = stopHeader.indexOf('stop_name');
const stopLatIdx = stopHeader.indexOf('stop_lat');
const stopLonIdx = stopHeader.indexOf('stop_lon');
const stopWheelchairIdx = stopHeader.indexOf('wheelchair_boarding');

const stopsMap = new Map();

for (let i = 1; i < stopLines.length; i++) {
  const line = stopLines[i];
  const parts = line.split(',');
  if (parts.length < 5) continue;
  const stopId = parts[stopIdIdx].trim();
  const stopCode = stopCodeIdx !== -1 ? parts[stopCodeIdx].trim() : '';
  const stopName = parts[stopNameIdx].trim();
  const stopLat = parseFloat(parts[stopLatIdx]);
  const stopLon = parseFloat(parts[stopLonIdx]);
  const wheelchair = stopWheelchairIdx !== -1 ? parseInt(parts[stopWheelchairIdx] || '0', 10) : 0;

  stopsMap.set(stopId, {
    id: stopId,
    code: stopCode,
    name: stopName,
    lat: stopLat,
    lon: stopLon,
    wheelchair,
    routes: []
  });
}

console.log(`Loaded ${stopsMap.size} stops.`);

// 3. Parse trips.txt to find representative trips and headsigns per route and direction
console.log('Parsing trips.txt...');
const tripsRaw = execSync(`unzip -p "${zipPath}" trips.txt`).toString('utf8');
const tripLines = tripsRaw.split('\n').filter(l => l.trim().length > 0);
const tripHeader = tripLines[0].split(',').map(s => s.trim());

const tripRouteIdIdx = tripHeader.indexOf('route_id');
const tripIdIdx = tripHeader.indexOf('trip_id');
const tripHeadsignIdx = tripHeader.indexOf('trip_headsign');
const tripDirectionIdx = tripHeader.indexOf('direction_id');
const tripShapeIdIdx = tripHeader.indexOf('shape_id');

const tripToRouteDirShape = new Map(); // tripId -> { routeId, directionId, shapeId, headsign }
const routeDirToTripId = new Map(); // `${routeId}_${directionId}` -> tripId
const routeDirToShapeId = new Map(); // `${routeId}_${directionId}` -> shapeId
const routeDirToHeadsign = new Map(); // `${routeId}_${directionId}` -> headsign

for (let i = 1; i < tripLines.length; i++) {
  const parts = tripLines[i].split(',');
  if (parts.length < 4) continue;
  const routeId = parts[tripRouteIdIdx].trim();
  const tripId = parts[tripIdIdx].trim();
  const headsign = tripHeadsignIdx !== -1 ? parts[tripHeadsignIdx].trim() : '';
  const directionId = tripDirectionIdx !== -1 ? parts[tripDirectionIdx].trim() : '0';
  const shapeId = tripShapeIdIdx !== -1 ? parts[tripShapeIdIdx].trim() : '';

  tripToRouteDirShape.set(tripId, { routeId, directionId, shapeId, headsign });

  const key = `${routeId}_${directionId}`;
  if (!routeDirToTripId.has(key)) {
    routeDirToTripId.set(key, tripId);
    routeDirToShapeId.set(key, shapeId);
    routeDirToHeadsign.set(key, headsign);
  }
}

console.log(`Mapped ${tripToRouteDirShape.size} trips.`);

// 4. Parse stop_times.txt for selected trips to build ordered stop lists for each direction
console.log('Extracting stop sequences from stop_times.txt...');
// We only need to check stop_times for the representative trips and to build stop->route relationships
const selectedTripIds = new Set(routeDirToTripId.values());
const routeDirStops = new Map(); // `${routeId}_${directionId}` -> array of { sequence, stopId }
const stopRoutesSet = new Map(); // stopId -> Set of routeIds

// Read stop_times.txt via temporary extracted file or stream
const tmpStopTimes = '/tmp/stop_times.txt';
execSync(`unzip -p "${zipPath}" stop_times.txt > ${tmpStopTimes}`);

const fileStream = fs.createReadStream(tmpStopTimes);
const rl = readline.createInterface({
  input: fileStream,
  crlfDelay: Infinity
});

let isHeader = true;
let stTripIdx = 0;
let stStopIdx = 3;
let stSeqIdx = 4;

rl.on('line', (line) => {
  if (isHeader) {
    const parts = line.split(',').map(s => s.trim());
    stTripIdx = parts.indexOf('trip_id');
    stStopIdx = parts.indexOf('stop_id');
    stSeqIdx = parts.indexOf('stop_sequence');
    isHeader = false;
    return;
  }
  const parts = line.split(',');
  if (parts.length < 4) return;
  const tripId = parts[stTripIdx].trim();
  const stopId = parts[stStopIdx].trim();
  const seq = parseInt(parts[stSeqIdx] || '0', 10);

  const tripInfo = tripToRouteDirShape.get(tripId);
  if (tripInfo) {
    // Add to stop->routes
    if (!stopRoutesSet.has(stopId)) {
      stopRoutesSet.set(stopId, new Set());
    }
    stopRoutesSet.get(stopId).add(tripInfo.routeId);

    // If it's a representative trip for that direction, record stop sequence
    if (selectedTripIds.has(tripId)) {
      const key = `${tripInfo.routeId}_${tripInfo.directionId}`;
      if (!routeDirStops.has(key)) {
        routeDirStops.set(key, []);
      }
      routeDirStops.get(key).push({ seq, stopId });
    }
  }
});

rl.on('close', () => {
  console.log('Finished reading stop_times.txt.');

  // Assign routes to stops
  for (const [stopId, rSet] of stopRoutesSet.entries()) {
    const stop = stopsMap.get(stopId);
    if (stop) {
      const routesList = [];
      for (const rId of rSet) {
        const r = routesMap.get(rId);
        if (r) {
          routesList.push({
            id: r.id,
            shortName: r.shortName,
            color: r.color,
            textColor: r.textColor,
            type: r.type,
            category: r.category
          });
        }
      }
      // Sort routes: Tram (A, B, C) first, then numerical (1, 2, ...), then E..., etc.
      routesList.sort((a, b) => {
        if (a.type !== b.type) return a.type - b.type;
        return a.shortName.localeCompare(b.shortName, undefined, { numeric: true });
      });
      stop.routes = routesList;
    }
  }

  // Populate direction stops into routes
  for (const [key, stopsList] of routeDirStops.entries()) {
    const [routeId, directionId] = key.split('_');
    const route = routesMap.get(routeId);
    if (route) {
      stopsList.sort((a, b) => a.seq - b.seq);
      const headsign = routeDirToHeadsign.get(key) || '';
      route.directions[directionId] = {
        directionId: parseInt(directionId, 10),
        headsign,
        stopIds: stopsList.map(s => s.stopId)
      };
    }
  }

  // 5. Parse shapes.txt for selected shapes (only the shapes needed for representative trips)
  console.log('Parsing shapes.txt...');
  const neededShapeIds = new Set(routeDirToShapeId.values());
  console.log(`Needed shape count: ${neededShapeIds.size}`);

  const tmpShapes = '/tmp/shapes.txt';
  execSync(`unzip -p "${zipPath}" shapes.txt > ${tmpShapes}`);

  const shapePointsMap = new Map(); // shapeId -> array of { seq, lat, lon }

  const shapeStream = fs.createReadStream(tmpShapes);
  const shapeRl = readline.createInterface({
    input: shapeStream,
    crlfDelay: Infinity
  });

  let isShapeHeader = true;
  let shIdIdx = 0;
  let shLatIdx = 1;
  let shLonIdx = 2;
  let shSeqIdx = 3;

  shapeRl.on('line', (line) => {
    if (isShapeHeader) {
      const parts = line.split(',').map(s => s.trim());
      shIdIdx = parts.indexOf('shape_id');
      shLatIdx = parts.indexOf('shape_pt_lat');
      shLonIdx = parts.indexOf('shape_pt_lon');
      shSeqIdx = parts.indexOf('shape_pt_sequence');
      isShapeHeader = false;
      return;
    }
    const parts = line.split(',');
    if (parts.length < 4) return;
    const shapeId = parts[shIdIdx].trim();
    if (neededShapeIds.has(shapeId)) {
      if (!shapePointsMap.has(shapeId)) {
        shapePointsMap.set(shapeId, []);
      }
      shapePointsMap.get(shapeId).push({
        seq: parseInt(parts[shSeqIdx] || '0', 10),
        lat: parseFloat(parts[shLatIdx]),
        lon: parseFloat(parts[shLonIdx])
      });
    }
  });

  shapeRl.on('close', () => {
    console.log('Finished reading shapes.txt.');

    // Build route geometries
    const routeGeometries = {};

    for (const [key, shapeId] of routeDirToShapeId.entries()) {
      const [routeId, directionId] = key.split('_');
      const pts = shapePointsMap.get(shapeId);
      if (pts && pts.length > 0) {
        pts.sort((a, b) => a.seq - b.seq);
        // Slightly decimate to keep map super fast while preserving crisp lines
        // If > 200 points, keep every 2nd point, except first and last
        const simplified = [];
        const step = pts.length > 300 ? 2 : 1;
        for (let i = 0; i < pts.length; i += step) {
          simplified.push([Number(pts[i].lat.toFixed(5)), Number(pts[i].lon.toFixed(5))]);
        }
        if (simplified[simplified.length - 1] !== pts[pts.length - 1]) {
          simplified.push([Number(pts[pts.length - 1].lat.toFixed(5)), Number(pts[pts.length - 1].lon.toFixed(5))]);
        }
        if (!routeGeometries[routeId]) {
          routeGeometries[routeId] = {};
        }
        routeGeometries[routeId][directionId] = simplified;
      }
    }

    // Convert routesMap and stopsMap to output
    const routesArray = Array.from(routesMap.values());
    const stopsArray = Array.from(stopsMap.values());

    const result = {
      agency: {
        id: 'IRIGO',
        name: 'Irigo (Angers)',
        url: 'https://www.irigo.fr/',
        timezone: 'Europe/Paris',
        city: 'Angers, France'
      },
      categories: [
        { id: 'all', label: 'Toutes les lignes', count: routesArray.length },
        { id: 'tram', label: 'Tramway (A, B, C)', count: routesArray.filter(r => r.category === 'tram').length },
        { id: 'majeure', label: 'Lignes Majeures (1-4)', count: routesArray.filter(r => r.category === 'majeure').length },
        { id: 'circulaire', label: 'Ligne Circulaire (5)', count: routesArray.filter(r => r.category === 'circulaire').length },
        { id: 'proximite', label: 'Lignes de Proximité (6-12)', count: routesArray.filter(r => r.category === 'proximite').length },
        { id: 'express', label: 'Lignes Express (E20-E25)', count: routesArray.filter(r => r.category === 'express').length },
        { id: 'suburbaine', label: 'Lignes Suburbaines (30-42)', count: routesArray.filter(r => r.category === 'suburbaine').length },
        { id: 'flex_navette', label: 'Navettes & Irigo Flex', count: routesArray.filter(r => r.category === 'flex_navette').length },
        { id: 'sco', label: 'Ligne SCO', count: routesArray.filter(r => r.category === 'sco').length },
        { id: 'scolaire', label: 'Circuits Scolaires (101-356)', count: routesArray.filter(r => r.category === 'scolaire').length }
      ],
      routes: routesArray,
      stops: stopsArray,
      shapes: routeGeometries
    };

    const outPath = path.join(outDir, 'gtfs-data.json');
    fs.writeFileSync(outPath, JSON.stringify(result));
    console.log(`Saved GTFS data to ${outPath} (${(fs.statSync(outPath).size / 1024 / 1024).toFixed(2)} MB).`);

    // Clean up temporary files
    try {
      fs.unlinkSync(tmpStopTimes);
      fs.unlinkSync(tmpShapes);
    } catch (e) {}

    console.log('GTFS preparation complete!');
  });
});
