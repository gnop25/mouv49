import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { VEHICLE_DIMENSIONS_M } from './vehicleBodyRules';

export interface CarGeometryPart {
  body: THREE.BufferGeometry;
  trim: THREE.BufferGeometry;
  emissive: THREE.BufferGeometry;
  shadow: THREE.BufferGeometry;
  skirt: THREE.BufferGeometry;
}

export interface VehicleGeometryBundle {
  // Standard 12m rigid bus (2 axles, 1 roof AC pod)
  busStdBody: THREE.BufferGeometry;
  busStdTrim: THREE.BufferGeometry;
  busStdEmissive: THREE.BufferGeometry;
  busStdBadge: THREE.BufferGeometry;
  busStdShadow: THREE.BufferGeometry;
  busStdSkirt: THREE.BufferGeometry;
  busStdTrail: THREE.BufferGeometry;

  // Articulated 18.2m bus split into independent curve-following bodies (front cabin + bellows + rear cabin)
  busArtFront: CarGeometryPart;
  busArtFrontBadge: THREE.BufferGeometry;
  busArtRear: CarGeometryPart;
  busArtRearTrail: THREE.BufferGeometry;
  busArtBellowsTrim: THREE.BufferGeometry;

  // Tram 36m split into 3 independent carriages + 2 flexible bellows pivots
  tramFront: CarGeometryPart;
  tramCenter: CarGeometryPart;
  tramCenterBadge: THREE.BufferGeometry;
  tramRear: CarGeometryPart;
  tramRearTrail: THREE.BufferGeometry;
  tramBellowsTrim: THREE.BufferGeometry;

  // Low-poly trees
  treeTrunk: THREE.BufferGeometry;
  treeCanopy: THREE.BufferGeometry;
  dispose: () => void;
}

function prepColoredPart(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo.clone();
  nonIndexed.computeVertexNormals();
  const count = nonIndexed.attributes.position.count;
  const col = new THREE.Color(hex);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  nonIndexed.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (!nonIndexed.attributes.uv) {
    nonIndexed.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  geo.dispose();
  return nonIndexed;
}

function makePositionedBox(
  w: number,
  l: number,
  h: number,
  x: number,
  y: number,
  z: number,
  color: number
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, l, h);
  g.translate(x, y, z);
  return prepColoredPart(g, color);
}

/**
 * Builds an extruded volumetric hull segment in right-handed meters
 * (X=East, Y=North/+front, Z=Up), with sloped windshields & beveled roof.
 */
function buildHullSection(
  yMin: number,
  yMax: number,
  widthM: number,
  heightM: number,
  frontInset: number,
  rearInset: number
): THREE.BufferGeometry {
  const baseZ = 0.34;
  const topZ = heightM - 0.08;
  const slopeStartZ = 1.18;

  const shape = new THREE.Shape();
  shape.moveTo(yMin, baseZ);
  shape.lineTo(yMax, baseZ);
  shape.lineTo(yMax, slopeStartZ);
  shape.lineTo(yMax - frontInset, topZ);
  shape.lineTo(yMin + rearInset, topZ);
  shape.lineTo(yMin, slopeStartZ);
  shape.closePath();

  const innerWidth = widthM - 0.14;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerWidth,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.08,
    bevelSegments: 2,
    steps: 1,
  });

  // Even permutation (X=width, Y=length/+North, Z=height) preserves outward CCW winding
  geo.translate(0, 0, -innerWidth / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const ox = pos.getX(i);
    const oy = pos.getY(i);
    const oz = pos.getZ(i);
    pos.setXYZ(i, oz, ox, oy);
  }
  geo.computeVertexNormals();
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
  if (nonIndexed !== geo) geo.dispose();
  return nonIndexed;
}

function buildSlopedWindshield(
  yEdge: number,
  width: number,
  heightM: number,
  inset: number,
  isFront: boolean
): THREE.BufferGeometry {
  const glassH = heightM * 0.5;
  const g = new THREE.BoxGeometry(width - 0.24, 0.09, glassH);
  const tilt = Math.atan2(inset, heightM - 1.18);
  g.rotateX(isFront ? tilt : -tilt);
  const sign = isFront ? 1 : -1;
  g.translate(0, sign * (Math.abs(yEdge) - inset * 0.46) + (isFront ? 0.03 : -0.03), heightM * 0.62);
  return prepColoredPart(g, 0x0b1736);
}

function addWheelAxle(parts: THREE.BufferGeometry[], halfW: number, wy: number) {
  for (const side of [-1, 1]) {
    const tire = new THREE.CylinderGeometry(0.46, 0.46, 0.28, 12);
    tire.rotateZ(Math.PI / 2);
    tire.translate(side * (halfW - 0.06), wy, 0.46);
    parts.push(prepColoredPart(tire, 0x070b14));

    const rim = new THREE.CylinderGeometry(0.24, 0.24, 0.3, 10);
    rim.rotateZ(Math.PI / 2);
    rim.translate(side * (halfW - 0.055), wy, 0.46);
    parts.push(prepColoredPart(rim, 0xcbd5e1));
  }
}

function buildPleatedBellows(widthM: number, heightM: number, lengthM: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(makePositionedBox(widthM - 0.2, lengthM, heightM - 0.42, 0, 0, heightM * 0.51, 0x0f172a));
  const ribCount = 5;
  const step = (lengthM - 0.22) / (ribCount - 1);
  for (let r = 0; r < ribCount; r++) {
    const ry = -lengthM / 2 + 0.11 + r * step;
    parts.push(
      makePositionedBox(
        widthM + 0.02,
        0.16,
        heightM - 0.32,
        0,
        ry,
        heightM * 0.52,
        r % 2 === 0 ? 0x1f2937 : 0x090f1d
      )
    );
  }
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

function buildGroundShadowPlane(lengthM: number, widthM: number, forwardPad = 5.5): THREE.BufferGeometry {
  const totalLen = lengthM + forwardPad * 2;
  const g = new THREE.PlaneGeometry(widthM + 3.0, totalLen);
  g.translate(0, forwardPad > 2 ? 2.2 : 0, 0.03);
  return g;
}

function buildNeonSkirtPlane(lengthM: number, widthM: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(widthM + 4.2, lengthM + 3.6);
  g.translate(0, 0, 0.09);
  return g;
}

function buildLightTrailPlane(lengthM: number, widthM: number, trailLen: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(widthM + 1.6, trailLen);
  g.translate(0, -(lengthM * 0.5 + trailLen * 0.5 - 1.0), 0.14);
  return g;
}

function makeQuad(
  bl: [number, number, number],
  br: [number, number, number],
  tr: [number, number, number],
  tl: [number, number, number]
): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array([...bl, ...br, ...tr, ...bl, ...tr, ...tl]);
  const uv = new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

function buildBadgeGeometry(_widthM: number, _heightM: number, isTram: boolean, isArt: boolean): THREE.BufferGeometry {
  // Single centered billboard quad (oriented face-on to the camera in the vertex shader)
  const half = isTram ? 1.85 : isArt ? 1.62 : 1.5;
  return makeQuad([-half, -half, 0], [half, -half, 0], [half, half, 0], [-half, half, 0]);
}

interface CarSpec {
  lengthM: number;
  widthM: number;
  heightM: number;
  frontInset: number;
  rearInset: number;
  hasFrontWindshield: boolean;
  hasRearWindshield: boolean;
  hasRearFlatWindow: boolean;
  hasFrontLights: boolean;
  hasRearLights: boolean;
  hasFrontBanner: boolean;
  hasRearBanner: boolean;
  hasPantograph?: boolean;
  hasRoofLed?: boolean;
  roofPodOffsetY?: number;
  roofPodLength?: number;
  windowBays: number;
  wheelOffsetsY: number[];
  shadowPad: number;
}

function buildCarPart(spec: CarSpec): CarGeometryPart {
  const { lengthM, widthM, heightM } = spec;
  const halfL = lengthM / 2;
  const halfW = widthM / 2;

  const body = buildHullSection(-halfL, halfL, widthM, heightM, spec.frontInset, spec.rearInset);

  const trimParts: THREE.BufferGeometry[] = [];
  trimParts.push(makePositionedBox(widthM - 0.04, lengthM - 0.06, 0.4, 0, 0, 0.46, 0x0c1428));
  if (spec.hasFrontWindshield) {
    trimParts.push(buildSlopedWindshield(halfL, widthM, heightM, spec.frontInset, true));
  }
  if (spec.hasRearWindshield) {
    trimParts.push(buildSlopedWindshield(-halfL, widthM, heightM, spec.rearInset, false));
  } else if (spec.hasRearFlatWindow) {
    trimParts.push(makePositionedBox(widthM - 0.3, 0.08, 0.94, 0, -halfL - 0.01, heightM * 0.65, 0x0c1428));
  }

  // Dark side window bands
  const sideInset = (spec.hasFrontWindshield ? 1.0 : 0.35) + (spec.hasRearWindshield ? 1.0 : 0.35);
  const sideLen = Math.max(2.0, lengthM - sideInset);
  const sideCenterY = (spec.hasRearWindshield ? 0.35 : 0) - (spec.hasFrontWindshield ? 0.35 : 0);
  trimParts.push(makePositionedBox(0.04, sideLen, heightM * 0.48, -(halfW + 0.004), sideCenterY, heightM * 0.6, 0x091124));
  trimParts.push(makePositionedBox(0.04, sideLen, heightM * 0.48, +(halfW + 0.004), sideCenterY, heightM * 0.6, 0x091124));

  // Roof pods / pantograph
  if (spec.roofPodLength) {
    trimParts.push(makePositionedBox(1.58, spec.roofPodLength, 0.26, 0, spec.roofPodOffsetY ?? 0, heightM + 0.1, 0x334155));
  }
  if (spec.hasPantograph) {
    trimParts.push(makePositionedBox(1.85, 0.18, 0.12, 0, 0, heightM + 0.55, 0x94a3b8));
    trimParts.push(makePositionedBox(0.14, 1.35, 0.48, 0, 0, heightM + 0.3, 0x475569));
  }

  for (const wy of spec.wheelOffsetsY) {
    addWheelAxle(trimParts, halfW, wy);
  }
  // Sleek dark tinted reflective side window bays (on glossy metallic trimParts, never flat white)
  const windowZ = heightM * 0.6;
  const windowH = heightM * 0.34;
  const usableStart = -halfL + (spec.hasRearWindshield ? 1.5 : 0.45);
  const usableEnd = halfL - (spec.hasFrontWindshield ? 1.5 : 0.45);
  const bayStep = (usableEnd - usableStart) / Math.max(1, spec.windowBays);
  const bayLen = bayStep * 0.8;
  for (let i = 0; i < spec.windowBays; i++) {
    const cy = usableStart + bayStep * (i + 0.5);
    const tintHex = i % 2 === 0 ? 0x0b1220 : 0x132038;
    trimParts.push(makePositionedBox(0.055, bayLen, windowH, -(halfW + 0.025), cy, windowZ, tintHex));
    trimParts.push(makePositionedBox(0.055, bayLen, windowH, +(halfW + 0.025), cy, windowZ, tintHex));
  }

  const trim = mergeGeometries(trimParts, false);
  trimParts.forEach((p) => p.dispose());

  // Emissive accents: subtle tram roof LED, destination banner, headlights & taillights
  const emParts: THREE.BufferGeometry[] = [];
  if (spec.hasRoofLed) {
    emParts.push(makePositionedBox(0.05, lengthM - 1.4, 0.08, -(halfW - 0.02), 0, heightM - 0.22, 0x38bdf8));
    emParts.push(makePositionedBox(0.05, lengthM - 1.4, 0.08, +(halfW - 0.02), 0, heightM - 0.22, 0x38bdf8));
  }
  if (spec.hasFrontBanner) {
    emParts.push(makePositionedBox(widthM * 0.58, 0.08, 0.22, 0, halfL - (spec.frontInset > 0.8 ? 0.78 : 0.46), heightM - 0.36, 0xfbbf24));
  }
  if (spec.hasRearBanner) {
    emParts.push(makePositionedBox(widthM * 0.58, 0.08, 0.22, 0, -halfL + (spec.rearInset > 0.8 ? 0.78 : 0.46), heightM - 0.36, 0xfbbf24));
  }
  const lightX = halfW - 0.38;
  if (spec.hasFrontLights) {
    emParts.push(makePositionedBox(0.4, 0.1, 0.18, -lightX, halfL + 0.04, 0.7, 0xe0f2fe));
    emParts.push(makePositionedBox(0.4, 0.1, 0.18, +lightX, halfL + 0.04, 0.7, 0xe0f2fe));
  }
  if (spec.hasRearLights) {
    emParts.push(makePositionedBox(0.4, 0.1, 0.18, -lightX, -halfL - 0.04, 0.72, 0xf43f5e));
    emParts.push(makePositionedBox(0.4, 0.1, 0.18, +lightX, -halfL - 0.04, 0.72, 0xf43f5e));
  }

  const emissive = mergeGeometries(emParts, false);
  emParts.forEach((p) => p.dispose());

  return {
    body,
    trim,
    emissive,
    shadow: buildGroundShadowPlane(lengthM, widthM, spec.shadowPad),
    skirt: buildNeonSkirtPlane(lengthM, widthM),
  };
}

function disposeCarPart(p: CarGeometryPart) {
  p.body.dispose();
  p.trim.dispose();
  p.emissive.dispose();
  p.shadow.dispose();
  p.skirt.dispose();
}

function buildTreeParts(): { trunk: THREE.BufferGeometry; canopy: THREE.BufferGeometry } {
  const trunkGeo = new THREE.CylinderGeometry(0.24, 0.36, 3.0, 6);
  trunkGeo.rotateX(Math.PI / 2);
  trunkGeo.translate(0, 0, 1.5);
  const trunk = trunkGeo.index ? trunkGeo.toNonIndexed() : trunkGeo;
  if (trunk !== trunkGeo) trunkGeo.dispose();

  const mainLobe = new THREE.IcosahedronGeometry(2.65, 0);
  mainLobe.scale(1.0, 0.96, 0.88);
  mainLobe.translate(0, 0, 4.45);
  const topLobe = new THREE.IcosahedronGeometry(1.75, 0);
  topLobe.scale(1.0, 1.0, 0.85);
  topLobe.translate(0.65, 0.45, 5.75);
  const sideLobe = new THREE.IcosahedronGeometry(1.55, 0);
  sideLobe.scale(0.95, 1.05, 0.82);
  sideLobe.translate(-0.85, -0.55, 4.05);

  const canopy = mergeGeometries(
    [
      mainLobe.index ? mainLobe.toNonIndexed() : mainLobe,
      topLobe.index ? topLobe.toNonIndexed() : topLobe,
      sideLobe.index ? sideLobe.toNonIndexed() : sideLobe,
    ],
    false
  );
  canopy.computeVertexNormals();
  mainLobe.dispose();
  topLobe.dispose();
  sideLobe.dispose();

  return { trunk, canopy };
}

export function createVehicleGeometryBundle(): VehicleGeometryBundle {
  // 1. Standard 12m rigid bus (2 axles, 1 roof AC unit)
  const std = VEHICLE_DIMENSIONS_M.bus_standard;
  const stdCar = buildCarPart({
    lengthM: std.lengthM,
    widthM: std.widthM,
    heightM: std.heightM,
    frontInset: 0.52,
    rearInset: 0.16,
    hasFrontWindshield: true,
    hasRearWindshield: false,
    hasRearFlatWindow: true,
    hasFrontLights: true,
    hasRearLights: true,
    hasFrontBanner: true,
    hasRearBanner: false,
    roofPodOffsetY: -1.4,
    roofPodLength: 2.5,
    windowBays: 4,
    wheelOffsetsY: [-3.55, 3.6],
    shadowPad: 5.0,
  });
  const busStdBadge = buildBadgeGeometry(std.widthM, std.heightM, false, false);
  const busStdTrail = buildLightTrailPlane(std.lengthM, std.widthM, 18.0);

  // 2. Articulated 18.2m bus: front cabin (9.4m) + flexible bellows (1.6m) + rear cabin (6.8m)
  const art = VEHICLE_DIMENSIONS_M.bus_articulated;
  const busArtFront = buildCarPart({
    lengthM: 9.4,
    widthM: art.widthM,
    heightM: art.heightM,
    frontInset: 0.58,
    rearInset: 0.06,
    hasFrontWindshield: true,
    hasRearWindshield: false,
    hasRearFlatWindow: false,
    hasFrontLights: true,
    hasRearLights: false,
    hasFrontBanner: true,
    hasRearBanner: false,
    roofPodOffsetY: -0.4,
    roofPodLength: 2.8,
    windowBays: 4,
    wheelOffsetsY: [-2.85, 2.35],
    shadowPad: 4.6,
  });
  const busArtFrontBadge = buildBadgeGeometry(art.widthM, art.heightM, false, true);
  const busArtRear = buildCarPart({
    lengthM: 6.8,
    widthM: art.widthM,
    heightM: art.heightM,
    frontInset: 0.06,
    rearInset: 0.16,
    hasFrontWindshield: false,
    hasRearWindshield: false,
    hasRearFlatWindow: true,
    hasFrontLights: false,
    hasRearLights: true,
    hasFrontBanner: false,
    hasRearBanner: false,
    roofPodOffsetY: -0.25,
    roofPodLength: 2.35,
    windowBays: 2,
    wheelOffsetsY: [-1.15],
    shadowPad: 1.5,
  });
  const busArtRearTrail = buildLightTrailPlane(6.8, art.widthM, 24.0);
  const busArtBellowsTrim = buildPleatedBellows(art.widthM, art.heightM, 1.6);

  // 3. Tram 36m: 3 articulated carriages (front 11.2m + center 10.8m + rear 11.2m) + 2 pleated bellows (1.6m)
  const trm = VEHICLE_DIMENSIONS_M.tram;
  const tramFront = buildCarPart({
    lengthM: 11.2,
    widthM: trm.widthM,
    heightM: trm.heightM,
    frontInset: 1.05,
    rearInset: 0.06,
    hasFrontWindshield: true,
    hasRearWindshield: false,
    hasRearFlatWindow: false,
    hasFrontLights: true,
    hasRearLights: false,
    hasFrontBanner: true,
    hasRearBanner: false,
    hasRoofLed: true,
    roofPodOffsetY: -0.6,
    roofPodLength: 3.4,
    windowBays: 3,
    wheelOffsetsY: [-1.2, 1.0],
    shadowPad: 4.5,
  });
  const tramCenter = buildCarPart({
    lengthM: 10.8,
    widthM: trm.widthM,
    heightM: trm.heightM,
    frontInset: 0.06,
    rearInset: 0.06,
    hasFrontWindshield: false,
    hasRearWindshield: false,
    hasRearFlatWindow: false,
    hasFrontLights: false,
    hasRearLights: false,
    hasFrontBanner: false,
    hasRearBanner: false,
    hasPantograph: true,
    hasRoofLed: true,
    roofPodOffsetY: 0,
    roofPodLength: 2.8,
    windowBays: 3,
    wheelOffsetsY: [-1.1, 1.1],
    shadowPad: 1.5,
  });
  const tramCenterBadge = buildBadgeGeometry(trm.widthM, trm.heightM, true, false);
  const tramRear = buildCarPart({
    lengthM: 11.2,
    widthM: trm.widthM,
    heightM: trm.heightM,
    frontInset: 0.06,
    rearInset: 1.05,
    hasFrontWindshield: false,
    hasRearWindshield: true,
    hasRearFlatWindow: false,
    hasFrontLights: false,
    hasRearLights: true,
    hasFrontBanner: false,
    hasRearBanner: true,
    hasRoofLed: true,
    roofPodOffsetY: 0.6,
    roofPodLength: 3.4,
    windowBays: 3,
    wheelOffsetsY: [-1.0, 1.2],
    shadowPad: 1.5,
  });
  const tramRearTrail = buildLightTrailPlane(11.2, trm.widthM, 44.0);
  const tramBellowsTrim = buildPleatedBellows(trm.widthM, trm.heightM, 1.6);

  const { trunk: treeTrunk, canopy: treeCanopy } = buildTreeParts();

  return {
    busStdBody: stdCar.body,
    busStdTrim: stdCar.trim,
    busStdEmissive: stdCar.emissive,
    busStdBadge,
    busStdShadow: stdCar.shadow,
    busStdSkirt: stdCar.skirt,
    busStdTrail,

    busArtFront,
    busArtFrontBadge,
    busArtRear,
    busArtRearTrail,
    busArtBellowsTrim,

    tramFront,
    tramCenter,
    tramCenterBadge,
    tramRear,
    tramRearTrail,
    tramBellowsTrim,

    treeTrunk,
    treeCanopy,
    dispose: () => {
      disposeCarPart(stdCar);
      busStdBadge.dispose();
      busStdTrail.dispose();
      disposeCarPart(busArtFront);
      busArtFrontBadge.dispose();
      disposeCarPart(busArtRear);
      busArtRearTrail.dispose();
      busArtBellowsTrim.dispose();
      disposeCarPart(tramFront);
      disposeCarPart(tramCenter);
      tramCenterBadge.dispose();
      disposeCarPart(tramRear);
      tramRearTrail.dispose();
      tramBellowsTrim.dispose();
      treeTrunk.dispose();
      treeCanopy.dispose();
    },
  };
}
