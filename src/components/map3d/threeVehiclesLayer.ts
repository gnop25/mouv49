import * as THREE from 'three';
import { CarGeometryPart, createVehicleGeometryBundle, VehicleGeometryBundle } from './threeVehicleGeometry';
import { VEHICLE_DIMENSIONS_M, VehicleBodyType } from './vehicleBodyRules';
import { VehicleArticulation } from './shapeTracker';

export const MAX_3D_VEHICLES = 300;
export const MAX_3D_TREES = 420;
const ATLAS_GRID = 16;
const CELL_PX = 96;

/**
 * Dynamic anti-fourmi scale multiplier by MapLibre zoom level:
 *  - z = 18   -> 1.38x (imposing articulated presence vs cobalt buildings & avenues)
 *  - z = 17   -> 1.56x
 *  - z = 16   -> 1.92x
 *  - z = 15   -> 2.92x
 *  - z = 13   -> 6.75x (clear visual floor at city overview)
 */
export function computeVehicleScaleFactor(zoom: number): number {
  const z = Math.max(9.5, Math.min(19.0, zoom));
  if (z >= 17.5) return 1.38;
  if (z >= 16) return 1.38 + (17.5 - z) * 0.36;
  return Math.min(11.8, 1.92 * Math.pow(1.52, 16 - z));
}

export interface VehicleInstanceInput {
  id: string;
  lon: number;
  lat: number;
  bearingDeg: number;
  isTram: boolean;
  bodyType?: VehicleBodyType;
  color: string;
  lineLabel: string;
  selected: boolean;
  isDwelling?: boolean;
  isStale?: boolean;
  articulation?: VehicleArticulation;
}

export interface TreeAnchorInput {
  lon: number;
  lat: number;
  scale: number;
  rotRad: number;
  tintHex: string;
}

interface MercatorProjector {
  toMercator: (lon: number, lat: number) => { x: number; y: number; meterScale: number };
}

function lonLatToMercator(lon: number, lat: number): { x: number; y: number; meterScale: number } {
  const x = (lon + 180) / 360;
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const y = 0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI);
  const meterScale = 1 / (2 * Math.PI * 6378137 * Math.cos((lat * Math.PI) / 180));
  return { x, y, meterScale };
}

class BadgeAtlasManager {
  public readonly canvas: HTMLCanvasElement;
  public readonly texture: THREE.CanvasTexture;
  private ctx: CanvasRenderingContext2D;
  private slots = new Map<string, number>();
  private nextSlot = 0;

  constructor(maxAnisotropy: number) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = ATLAS_GRID * CELL_PX;
    this.canvas.height = ATLAS_GRID * CELL_PX;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = Math.min(8, maxAnisotropy);
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.getSlotOffset('#008E8C', '•');
  }

  public getSlotOffset(color: string, label: string): [number, number] {
    const key = `${color}:${label}`;
    let slot = this.slots.get(key);
    if (slot == null) {
      slot = this.nextSlot % (ATLAS_GRID * ATLAS_GRID);
      this.nextSlot++;
      this.slots.set(key, slot);
      this.drawCell(slot, color, label || '•');
    }
    const col = slot % ATLAS_GRID;
    const row = Math.floor(slot / ATLAS_GRID);
    return [col / ATLAS_GRID, 1 - (row + 1) / ATLAS_GRID];
  }

  private drawCell(slot: number, color: string, label: string) {
    const col = slot % ATLAS_GRID;
    const row = Math.floor(slot / ATLAS_GRID);
    const ox = col * CELL_PX;
    const oy = row * CELL_PX;
    const ctx = this.ctx;
    ctx.clearRect(ox, oy, CELL_PX, CELL_PX);

    const padX = 8;
    const padY = 18;
    const w = CELL_PX - padX * 2;
    const h = CELL_PX - padY * 2;
    const r = h / 2;

    // Dark 2026 pill badge (#0F141D/92) with fine border in official line color + live dot
    ctx.beginPath();
    ctx.roundRect(ox + padX, oy + padY, w, h, r);
    ctx.fillStyle = 'rgba(15, 20, 29, 0.92)';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = color;
    ctx.stroke();

    // Small live dot inside left side of pill
    const dotX = ox + padX + 15;
    const dotY = oy + CELL_PX / 2;
    ctx.beginPath();
    ctx.arc(dotX, dotY, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#34D399';
    ctx.fill();

    // Crisp white tabular numeral label
    ctx.fillStyle = '#F8FAFC';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const fontSize = label.length >= 4 ? 22 : label.length === 3 ? 26 : label.length === 2 ? 32 : 36;
    ctx.font = `800 ${fontSize}px 'Plus Jakarta Sans', system-ui, sans-serif`;
    ctx.fillText(label, ox + CELL_PX / 2 + 6, oy + CELL_PX / 2 + 1, w - 26);

    this.texture.needsUpdate = true;
  }

  public dispose() {
    this.texture.dispose();
  }
}

function createGroundShadowAndBeamTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const beamGrad = ctx.createLinearGradient(w / 2, h * 0.44, w / 2, 4);
  beamGrad.addColorStop(0, 'rgba(255, 251, 235, 0.5)');
  beamGrad.addColorStop(0.45, 'rgba(186, 230, 253, 0.22)');
  beamGrad.addColorStop(1, 'rgba(186, 230, 253, 0)');
  ctx.fillStyle = beamGrad;
  ctx.beginPath();
  ctx.moveTo(w * 0.34, h * 0.44);
  ctx.lineTo(w * 0.66, h * 0.44);
  ctx.lineTo(w * 0.96, 6);
  ctx.lineTo(w * 0.04, 6);
  ctx.closePath();
  ctx.fill();

  const shadowGrad = ctx.createRadialGradient(w / 2, h * 0.62, 12, w / 2, h * 0.62, 54);
  shadowGrad.addColorStop(0, 'rgba(2, 6, 23, 0.62)');
  shadowGrad.addColorStop(0.6, 'rgba(2, 6, 23, 0.28)');
  shadowGrad.addColorStop(1, 'rgba(2, 6, 23, 0)');
  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.ellipse(w / 2, h * 0.62, 42, 74, 0, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createNeonSkirtTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size * 0.48);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
  grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.5)');
  grad.addColorStop(0.75, 'rgba(255, 255, 255, 0.16)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLightTrailTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const drawStreak = (xPct: number, widthPx: number, coreRgb: string, alpha: number) => {
    const x = w * xPct;
    const grad = ctx.createLinearGradient(x, 0, x, h);
    grad.addColorStop(0, `rgba(${coreRgb}, ${alpha})`);
    grad.addColorStop(0.32, `rgba(${coreRgb}, ${alpha * 0.55})`);
    grad.addColorStop(0.72, `rgba(${coreRgb}, ${alpha * 0.14})`);
    grad.addColorStop(1, `rgba(${coreRgb}, 0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(x - widthPx / 2, 0, widthPx, h);
  };

  drawStreak(0.24, 24, '255, 65, 110', 0.42);
  drawStreak(0.76, 24, '255, 65, 110', 0.42);
  drawStreak(0.24, 6, '255, 255, 255', 0.85);
  drawStreak(0.76, 6, '255, 255, 255', 0.85);
  drawStreak(0.5, 12, '147, 197, 253', 0.28);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createAtlasBadgeMaterial(atlasTex: THREE.CanvasTexture): THREE.ShaderMaterial {
  const cellSize = (1 / ATLAS_GRID).toFixed(6);
  return new THREE.ShaderMaterial({
    uniforms: {
      uAtlas: { value: atlasTex },
      uCamRight: { value: new THREE.Vector3(1, 0, 0) },
      uCamUp: { value: new THREE.Vector3(0, 1, 0) },
    },
    vertexShader: `
      uniform vec3 uCamRight;
      uniform vec3 uCamUp;
      attribute vec2 aAtlasOffset;
      varying vec2 vCellUv;
      void main() {
        vCellUv = aAtlasOffset + uv * ${cellSize};
        vec3 anchor = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float s = max(length(instanceMatrix[0].xyz), 0.001);
        vec3 billboardPos = anchor + (uCamRight * position.x + uCamUp * position.y) * s;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(billboardPos, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uAtlas;
      varying vec2 vCellUv;
      void main() {
        vec4 tex = texture2D(uAtlas, vCellUv);
        if (tex.a < 0.08) discard;
        gl_FragColor = tex;
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: false,
  });
}

interface CarMeshGroup {
  body: THREE.InstancedMesh;
  trim: THREE.InstancedMesh;
  emissive: THREE.InstancedMesh;
  shadow: THREE.InstancedMesh;
  skirt: THREE.InstancedMesh;
}

export class ThreeVehiclesCustomLayer {
  public readonly id = 'vehicles-3d-layer';
  public readonly type = 'custom' as const;
  public readonly renderingMode = '3d' as const;

  private map: any = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.Camera();
  private ambientLight!: THREE.AmbientLight;
  private keyLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private bundle: VehicleGeometryBundle | null = null;
  private atlas: BadgeAtlasManager | null = null;
  private shadowTex: THREE.CanvasTexture | null = null;
  private skirtTex: THREE.CanvasTexture | null = null;
  private trailTex: THREE.CanvasTexture | null = null;

  private bodyMat!: THREE.MeshStandardMaterial;
  private trimMat!: THREE.MeshStandardMaterial;
  private emissiveMat!: THREE.MeshBasicMaterial;
  private badgeMat!: THREE.ShaderMaterial;
  private shadowMat!: THREE.MeshBasicMaterial;
  private skirtMat!: THREE.MeshBasicMaterial;
  private trailMat!: THREE.MeshBasicMaterial;
  private treeTrunkMat!: THREE.MeshStandardMaterial;
  private treeCanopyMat!: THREE.MeshStandardMaterial;

  // Standard 12m bus meshes
  private busStd!: CarMeshGroup;
  private busStdBadgeMesh!: THREE.InstancedMesh;
  private busStdTrailMesh!: THREE.InstancedMesh;

  // Articulated 18.2m bus meshes (front + bellows + rear)
  private busArtFront!: CarMeshGroup;
  private busArtRear!: CarMeshGroup;
  private busArtFrontBadgeMesh!: THREE.InstancedMesh;
  private busArtRearTrailMesh!: THREE.InstancedMesh;
  private busArtBellowsMesh!: THREE.InstancedMesh;

  // Tram 36m meshes (front + center + rear + 2× bellows)
  private tramFront!: CarMeshGroup;
  private tramCenter!: CarMeshGroup;
  private tramRear!: CarMeshGroup;
  private tramCenterBadgeMesh!: THREE.InstancedMesh;
  private tramRearTrailMesh!: THREE.InstancedMesh;
  private tramBellowsMesh!: THREE.InstancedMesh;

  private treeTrunkMesh!: THREE.InstancedMesh;
  private treeCanopyMesh!: THREE.InstancedMesh;
  private pendingTrees: TreeAnchorInput[] = [];

  private busStdOffsets = new Float32Array(MAX_3D_VEHICLES * 2);
  private busArtOffsets = new Float32Array(MAX_3D_VEHICLES * 2);
  private tramOffsets = new Float32Array(MAX_3D_VEHICLES * 2);
  private originMerc: { x: number; y: number; meterScale: number };
  private visible = true;
  private isDark = false;
  private latestMvp = new THREE.Matrix4();
  private screenHits: Array<{ id: string; lx: number; ly: number }> = [];
  private projector: MercatorProjector = { toMercator: lonLatToMercator };

  private readonly tmpMat4 = new THREE.Matrix4();
  private readonly tmpSceneScaleMat = new THREE.Matrix4();
  private readonly tmpMvp = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpAxisZ = new THREE.Vector3(0, 0, 1);
  private readonly tmpColor = new THREE.Color();

  constructor(initialCenter: [number, number], isDark: boolean) {
    this.isDark = isDark;
    this.originMerc = lonLatToMercator(initialCenter[0], initialCenter[1]);
  }

  public setOrigin(center: [number, number]) {
    this.originMerc = this.projector.toMercator(center[0], center[1]);
  }

  public setVisible(visible: boolean) {
    this.visible = visible;
    this.map?.triggerRepaint?.();
  }

  public setDarkMode(isDark: boolean) {
    this.isDark = isDark;
    if (this.hemiLight && this.keyLight && this.ambientLight) {
      this.ambientLight.intensity = isDark ? 0.92 : 1.15;
      this.keyLight.intensity = isDark ? 2.45 : 2.55;
      this.hemiLight.intensity = 1.35;
    }
    if (this.skirtMat) this.skirtMat.opacity = isDark ? 0.62 : 0.28;
    if (this.trailMat) this.trailMat.opacity = isDark ? 0.78 : 0.22;
    this.map?.triggerRepaint?.();
  }

  public isInitialized(): boolean {
    return Boolean(this.renderer && this.busStd && this.busArtFront && this.tramCenter);
  }

  public setCityTrees(trees: TreeAnchorInput[]) {
    this.pendingTrees = trees.slice(0, MAX_3D_TREES);
    this.applyTreeInstances();
  }

  private applyTreeInstances() {
    if (!this.treeTrunkMesh || !this.treeCanopyMesh) return;
    const count = Math.min(this.pendingTrees.length, MAX_3D_TREES);
    for (let i = 0; i < count; i++) {
      const t = this.pendingTrees[i];
      const merc = this.projector.toMercator(t.lon, t.lat);
      const lx = (merc.x - this.originMerc.x) / this.originMerc.meterScale;
      const ly = -(merc.y - this.originMerc.y) / this.originMerc.meterScale;
      const latRatio = merc.meterScale / this.originMerc.meterScale;
      const s = latRatio * t.scale;

      this.tmpPos.set(lx, ly, 0.02);
      this.tmpQuat.setFromAxisAngle(this.tmpAxisZ, t.rotRad);
      this.tmpScale.set(s, s, s);
      this.tmpMat4.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.tmpColor.set(t.tintHex);

      this.treeTrunkMesh.setMatrixAt(i, this.tmpMat4);
      this.treeCanopyMesh.setMatrixAt(i, this.tmpMat4);
      this.treeCanopyMesh.setColorAt(i, this.tmpColor);
    }
    this.treeTrunkMesh.count = count;
    this.treeCanopyMesh.count = count;
    if (count > 0) {
      this.treeTrunkMesh.instanceMatrix.needsUpdate = true;
      this.treeCanopyMesh.instanceMatrix.needsUpdate = true;
      if (this.treeCanopyMesh.instanceColor) this.treeCanopyMesh.instanceColor.needsUpdate = true;
    }
    this.map?.triggerRepaint?.();
  }

  private makeCarMeshGroup(part: CarGeometryPart, maxCount = MAX_3D_VEHICLES): CarMeshGroup {
    const body = new THREE.InstancedMesh(part.body, this.bodyMat, maxCount);
    const trim = new THREE.InstancedMesh(part.trim, this.trimMat, maxCount);
    const emissive = new THREE.InstancedMesh(part.emissive, this.emissiveMat, maxCount);
    const shadow = new THREE.InstancedMesh(part.shadow, this.shadowMat, maxCount);
    const skirt = new THREE.InstancedMesh(part.skirt, this.skirtMat, maxCount);
    for (const m of [shadow, skirt, body, trim, emissive]) {
      m.count = 0;
      m.frustumCulled = false;
      this.scene.add(m);
    }
    return { body, trim, emissive, shadow, skirt };
  }

  public onAdd(map: any, gl: WebGL2RenderingContext) {
    this.map = map;
    this.scene.clear();
    const renderer = new THREE.WebGLRenderer({
      canvas: map.getCanvas(),
      context: gl,
      antialias: true,
    });
    renderer.autoClear = false;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer = renderer;

    this.ambientLight = new THREE.AmbientLight(0xdbeafe, this.isDark ? 0.92 : 1.15);
    this.scene.add(this.ambientLight);

    this.keyLight = new THREE.DirectionalLight(0xf1f5f9, this.isDark ? 2.45 : 2.55);
    this.keyLight.position.set(160, -190, 290);
    this.scene.add(this.keyLight);

    this.hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x0f1f4a, 1.35);
    this.scene.add(this.hemiLight);

    this.bundle = createVehicleGeometryBundle();
    this.atlas = new BadgeAtlasManager(renderer.capabilities.getMaxAnisotropy());
    this.shadowTex = createGroundShadowAndBeamTexture();
    this.skirtTex = createNeonSkirtTexture();
    this.trailTex = createLightTrailTexture();

    this.bodyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.22,
      metalness: 0.48,
      emissive: 0x050b18,
      emissiveIntensity: 0.14,
    });
    this.trimMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.25,
      metalness: 0.65,
    });
    this.emissiveMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      toneMapped: false,
    });
    this.badgeMat = createAtlasBadgeMaterial(this.atlas.texture);
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: this.shadowTex,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    this.skirtMat = new THREE.MeshBasicMaterial({
      map: this.skirtTex,
      color: 0xffffff,
      transparent: true,
      opacity: this.isDark ? 0.62 : 0.28,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.trailMat = new THREE.MeshBasicMaterial({
      map: this.trailTex,
      color: 0xffffff,
      transparent: true,
      opacity: this.isDark ? 0.78 : 0.22,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.treeTrunkMat = new THREE.MeshStandardMaterial({
      color: 0x262121,
      roughness: 0.9,
      metalness: 0.05,
    });
    this.treeCanopyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.85,
      metalness: 0.04,
      flatShading: true,
    });

    const addBadgeAndTrail = (badgeGeo: THREE.BufferGeometry, trailGeo: THREE.BufferGeometry, offsets: Float32Array) => {
      badgeGeo.setAttribute('aAtlasOffset', new THREE.InstancedBufferAttribute(offsets, 2));
      const badge = new THREE.InstancedMesh(badgeGeo, this.badgeMat, MAX_3D_VEHICLES);
      const trail = new THREE.InstancedMesh(trailGeo, this.trailMat, MAX_3D_VEHICLES);
      badge.count = 0;
      trail.count = 0;
      badge.frustumCulled = false;
      trail.frustumCulled = false;
      badge.renderOrder = 20;
      this.scene.add(trail);
      this.scene.add(badge);
      return { badge, trail };
    };

    // Standard 12m bus
    this.busStd = this.makeCarMeshGroup({
      body: this.bundle.busStdBody,
      trim: this.bundle.busStdTrim,
      emissive: this.bundle.busStdEmissive,
      shadow: this.bundle.busStdShadow,
      skirt: this.bundle.busStdSkirt,
    });
    const stdBT = addBadgeAndTrail(this.bundle.busStdBadge, this.bundle.busStdTrail, this.busStdOffsets);
    this.busStdBadgeMesh = stdBT.badge;
    this.busStdTrailMesh = stdBT.trail;

    // Articulated 18.2m bus (front + bellows + rear)
    this.busArtFront = this.makeCarMeshGroup(this.bundle.busArtFront);
    this.busArtRear = this.makeCarMeshGroup(this.bundle.busArtRear);
    this.busArtBellowsMesh = new THREE.InstancedMesh(this.bundle.busArtBellowsTrim, this.trimMat, MAX_3D_VEHICLES);
    this.busArtBellowsMesh.count = 0;
    this.busArtBellowsMesh.frustumCulled = false;
    this.scene.add(this.busArtBellowsMesh);
    const artBT = addBadgeAndTrail(this.bundle.busArtFrontBadge, this.bundle.busArtRearTrail, this.busArtOffsets);
    this.busArtFrontBadgeMesh = artBT.badge;
    this.busArtRearTrailMesh = artBT.trail;

    // Tram 36m (3 carriages + 2 pleated bellows)
    this.tramFront = this.makeCarMeshGroup(this.bundle.tramFront);
    this.tramCenter = this.makeCarMeshGroup(this.bundle.tramCenter);
    this.tramRear = this.makeCarMeshGroup(this.bundle.tramRear);
    this.tramBellowsMesh = new THREE.InstancedMesh(this.bundle.tramBellowsTrim, this.trimMat, MAX_3D_VEHICLES * 2);
    this.tramBellowsMesh.count = 0;
    this.tramBellowsMesh.frustumCulled = false;
    this.scene.add(this.tramBellowsMesh);
    const tramBT = addBadgeAndTrail(this.bundle.tramCenterBadge, this.bundle.tramRearTrail, this.tramOffsets);
    this.tramCenterBadgeMesh = tramBT.badge;
    this.tramRearTrailMesh = tramBT.trail;

    // Low-poly avenue trees
    this.treeTrunkMesh = new THREE.InstancedMesh(this.bundle.treeTrunk, this.treeTrunkMat, MAX_3D_TREES);
    this.treeCanopyMesh = new THREE.InstancedMesh(this.bundle.treeCanopy, this.treeCanopyMat, MAX_3D_TREES);
    this.treeTrunkMesh.count = 0;
    this.treeCanopyMesh.count = 0;
    this.treeTrunkMesh.frustumCulled = false;
    this.treeCanopyMesh.frustumCulled = false;
    this.scene.add(this.treeTrunkMesh);
    this.scene.add(this.treeCanopyMesh);

    if (this.pendingTrees.length > 0) {
      this.applyTreeInstances();
    }
  }

  private composePose(lon: number, lat: number, bearingDeg: number, scale: number): { lx: number; ly: number } {
    const merc = this.projector.toMercator(lon, lat);
    const lx = (merc.x - this.originMerc.x) / this.originMerc.meterScale;
    const ly = -(merc.y - this.originMerc.y) / this.originMerc.meterScale;
    this.tmpPos.set(lx, ly, 0.24 * scale);
    this.tmpQuat.setFromAxisAngle(this.tmpAxisZ, -(bearingDeg * Math.PI) / 180);
    this.tmpScale.set(scale, scale, scale);
    this.tmpMat4.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
    return { lx, ly };
  }

  private writeElevatedBadgeMatrix(mesh: THREE.InstancedMesh, idx: number, lx: number, ly: number, liftM: number, scale: number) {
    this.tmpPos.set(lx, ly, (0.24 + liftM) * scale);
    this.tmpQuat.identity();
    this.tmpScale.set(scale, scale, scale);
    this.tmpMat4.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
    mesh.setMatrixAt(idx, this.tmpMat4);
  }

  private writeCarMatrix(grp: CarMeshGroup, idx: number, color: THREE.Color) {
    grp.body.setMatrixAt(idx, this.tmpMat4);
    grp.body.setColorAt(idx, color);
    grp.trim.setMatrixAt(idx, this.tmpMat4);
    grp.emissive.setMatrixAt(idx, this.tmpMat4);
    grp.shadow.setMatrixAt(idx, this.tmpMat4);
    grp.skirt.setMatrixAt(idx, this.tmpMat4);
    grp.skirt.setColorAt(idx, color);
  }

  public updateInstances(items: VehicleInstanceInput[]) {
    if (!this.busStd || !this.busArtFront || !this.tramCenter || !this.atlas) return;
    let busStdIdx = 0;
    let busArtIdx = 0;
    let tramIdx = 0;
    let tramBellowsIdx = 0;
    this.screenHits.length = 0;

    const zoom = typeof this.map?.getZoom === 'function' ? this.map.getZoom() : 16;
    // LOD: keep 3D vehicles visible across city-wide views without disappearing around z13-14
    const lodVisible = zoom >= 12.6;
    const zoomBoost = computeVehicleScaleFactor(zoom);

    for (let i = 0; lodVisible && i < items.length && i < MAX_3D_VEHICLES; i++) {
      const v = items[i];
      const baseMerc = this.projector.toMercator(v.lon, v.lat);
      const latRatio = baseMerc.meterScale / this.originMerc.meterScale;
      const s = latRatio * zoomBoost * (v.selected ? 1.18 : 1.0);
      this.tmpColor.set(v.color);
      if (v.isStale) {
        this.tmpColor.lerp(new THREE.Color(0x475569), 0.62);
      } else {
        // Slightly deepen saturated livery for sleek 2026 silhouette contrast
        this.tmpColor.multiplyScalar(0.88);
      }
      const [uOff, vOff] = this.atlas.getSlotOffset(v.isStale ? '#64748B' : v.color, v.lineLabel);

      const resolvedType: VehicleBodyType = v.bodyType ?? (v.isTram ? 'tram' : 'bus_standard');
      const art = v.articulation;

      if (resolvedType === 'tram') {
        if (tramIdx >= MAX_3D_VEHICLES) continue;
        // Center car (+ single elevated camera-facing billboard badge + hit point)
        const cPose = art?.center || { lon: v.lon, lat: v.lat, bearingDeg: v.bearingDeg };
        const hit = this.composePose(cPose.lon, cPose.lat, cPose.bearingDeg, s);
        this.writeCarMatrix(this.tramCenter, tramIdx, this.tmpColor);
        this.writeElevatedBadgeMatrix(
          this.tramCenterBadgeMesh,
          tramIdx,
          hit.lx,
          hit.ly,
          VEHICLE_DIMENSIONS_M.tram.heightM + 3.05,
          s
        );
        this.tramOffsets[tramIdx * 2] = uOff;
        this.tramOffsets[tramIdx * 2 + 1] = vOff;
        this.screenHits.push({ id: v.id, lx: hit.lx, ly: hit.ly });

        // Front cab
        const fPose = art?.front || cPose;
        this.composePose(fPose.lon, fPose.lat, fPose.bearingDeg, s);
        this.writeCarMatrix(this.tramFront, tramIdx, this.tmpColor);

        // Rear cab (+ trailing light streaks emitting from rear taillights!)
        const rPose = art?.rear || cPose;
        this.composePose(rPose.lon, rPose.lat, rPose.bearingDeg, s);
        this.writeCarMatrix(this.tramRear, tramIdx, this.tmpColor);
        if (v.isDwelling) {
          this.tmpScale.set(s, s * 0.25, s);
          this.tmpMat4.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        }
        this.tramRearTrailMesh.setMatrixAt(tramIdx, this.tmpMat4);

        // Two pleated bellows pivots following the rail curve
        const bfPose = art?.bellowsFront || cPose;
        this.composePose(bfPose.lon, bfPose.lat, bfPose.bearingDeg, s);
        this.tramBellowsMesh.setMatrixAt(tramBellowsIdx++, this.tmpMat4);

        const brPose = art?.bellowsRear || cPose;
        this.composePose(brPose.lon, brPose.lat, brPose.bearingDeg, s);
        this.tramBellowsMesh.setMatrixAt(tramBellowsIdx++, this.tmpMat4);

        tramIdx++;
      } else if (resolvedType === 'bus_articulated') {
        if (busArtIdx >= MAX_3D_VEHICLES) continue;
        // Front cabin (+ single elevated camera-facing billboard badge + hit point)
        const fPose = art?.front || { lon: v.lon, lat: v.lat, bearingDeg: v.bearingDeg };
        const hit = this.composePose(fPose.lon, fPose.lat, fPose.bearingDeg, s);
        this.writeCarMatrix(this.busArtFront, busArtIdx, this.tmpColor);
        this.writeElevatedBadgeMatrix(
          this.busArtFrontBadgeMesh,
          busArtIdx,
          hit.lx,
          hit.ly,
          VEHICLE_DIMENSIONS_M.bus_articulated.heightM + 2.45,
          s
        );
        this.busArtOffsets[busArtIdx * 2] = uOff;
        this.busArtOffsets[busArtIdx * 2 + 1] = vOff;
        this.screenHits.push({ id: v.id, lx: hit.lx, ly: hit.ly });

        // Central pleated accordion bellows
        const bPose = art?.bellowsRear || fPose;
        this.composePose(bPose.lon, bPose.lat, bPose.bearingDeg, s);
        this.busArtBellowsMesh.setMatrixAt(busArtIdx, this.tmpMat4);

        // Rear cabin (+ trailing light streaks curving cleanly behind the rear)
        const rPose = art?.rear || fPose;
        this.composePose(rPose.lon, rPose.lat, rPose.bearingDeg, s);
        this.writeCarMatrix(this.busArtRear, busArtIdx, this.tmpColor);
        if (v.isDwelling) {
          this.tmpScale.set(s, s * 0.2, s);
          this.tmpMat4.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        }
        this.busArtRearTrailMesh.setMatrixAt(busArtIdx, this.tmpMat4);

        busArtIdx++;
      } else {
        if (busStdIdx >= MAX_3D_VEHICLES) continue;
        const hit = this.composePose(v.lon, v.lat, v.bearingDeg, s);
        this.writeCarMatrix(this.busStd, busStdIdx, this.tmpColor);
        this.writeElevatedBadgeMatrix(
          this.busStdBadgeMesh,
          busStdIdx,
          hit.lx,
          hit.ly,
          VEHICLE_DIMENSIONS_M.bus_standard.heightM + 2.35,
          s
        );
        this.composePose(v.lon, v.lat, v.bearingDeg, s);
        if (v.isDwelling) {
          this.tmpScale.set(s, s * 0.2, s);
          this.tmpMat4.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        }
        this.busStdTrailMesh.setMatrixAt(busStdIdx, this.tmpMat4);
        this.busStdOffsets[busStdIdx * 2] = uOff;
        this.busStdOffsets[busStdIdx * 2 + 1] = vOff;
        this.screenHits.push({ id: v.id, lx: hit.lx, ly: hit.ly });
        busStdIdx++;
      }
    }

    const syncCarGroup = (grp: CarMeshGroup, count: number) => {
      grp.body.count = count;
      grp.trim.count = count;
      grp.emissive.count = count;
      grp.shadow.count = count;
      grp.skirt.count = count;
      if (count > 0) {
        grp.body.instanceMatrix.needsUpdate = true;
        if (grp.body.instanceColor) grp.body.instanceColor.needsUpdate = true;
        grp.trim.instanceMatrix.needsUpdate = true;
        grp.emissive.instanceMatrix.needsUpdate = true;
        grp.shadow.instanceMatrix.needsUpdate = true;
        grp.skirt.instanceMatrix.needsUpdate = true;
        if (grp.skirt.instanceColor) grp.skirt.instanceColor.needsUpdate = true;
      }
    };

    syncCarGroup(this.busStd, busStdIdx);
    this.busStdBadgeMesh.count = busStdIdx;
    this.busStdTrailMesh.count = busStdIdx;
    if (busStdIdx > 0) {
      this.busStdBadgeMesh.instanceMatrix.needsUpdate = true;
      this.busStdTrailMesh.instanceMatrix.needsUpdate = true;
      (this.busStdBadgeMesh.geometry.attributes.aAtlasOffset as THREE.InstancedBufferAttribute).needsUpdate = true;
    }

    syncCarGroup(this.busArtFront, busArtIdx);
    syncCarGroup(this.busArtRear, busArtIdx);
    this.busArtBellowsMesh.count = busArtIdx;
    this.busArtFrontBadgeMesh.count = busArtIdx;
    this.busArtRearTrailMesh.count = busArtIdx;
    if (busArtIdx > 0) {
      this.busArtBellowsMesh.instanceMatrix.needsUpdate = true;
      this.busArtFrontBadgeMesh.instanceMatrix.needsUpdate = true;
      this.busArtRearTrailMesh.instanceMatrix.needsUpdate = true;
      (this.busArtFrontBadgeMesh.geometry.attributes.aAtlasOffset as THREE.InstancedBufferAttribute).needsUpdate = true;
    }

    syncCarGroup(this.tramFront, tramIdx);
    syncCarGroup(this.tramCenter, tramIdx);
    syncCarGroup(this.tramRear, tramIdx);
    this.tramBellowsMesh.count = tramBellowsIdx;
    this.tramCenterBadgeMesh.count = tramIdx;
    this.tramRearTrailMesh.count = tramIdx;
    if (tramIdx > 0) {
      this.tramBellowsMesh.instanceMatrix.needsUpdate = true;
      this.tramCenterBadgeMesh.instanceMatrix.needsUpdate = true;
      this.tramRearTrailMesh.instanceMatrix.needsUpdate = true;
      (this.tramCenterBadgeMesh.geometry.attributes.aAtlasOffset as THREE.InstancedBufferAttribute).needsUpdate = true;
    }

    this.map?.triggerRepaint?.();
  }

  public pickVehicleAtPoint(clientX: number, clientY: number, canvasRect: DOMRect): string | null {
    if (!this.visible || this.screenHits.length === 0) return null;
    const px = clientX - canvasRect.left;
    const py = clientY - canvasRect.top;
    let bestId: string | null = null;
    let bestDist = 30;

    for (let i = 0; i < this.screenHits.length; i++) {
      const h = this.screenHits[i];
      this.tmpPos.set(h.lx, h.ly, 2.2).applyMatrix4(this.latestMvp);
      const sx = (this.tmpPos.x + 1) * 0.5 * canvasRect.width;
      const sy = (1 - this.tmpPos.y) * 0.5 * canvasRect.height;
      const d = Math.hypot(sx - px, sy - py);
      if (d < bestDist) {
        bestDist = d;
        bestId = h.id;
      }
    }
    return bestId;
  }

  public render(_gl: WebGL2RenderingContext, args: any) {
    if (!this.visible || !this.renderer) return;
    if (
      this.busStd.body.count === 0 &&
      this.busArtFront.body.count === 0 &&
      this.tramCenter.body.count === 0 &&
      this.treeCanopyMesh.count === 0
    ) {
      return;
    }

    const rawMatrix = Array.isArray(args)
      ? args
      : args?.defaultProjectionData?.mainMatrix || args?.modelViewProjectionMatrix;
    if (!rawMatrix) return;

    try {
      this.tmpMvp.fromArray(rawMatrix);
      const s = this.originMerc.meterScale;
      this.tmpSceneScaleMat.makeScale(s, -s, s);
      this.tmpMat4.makeTranslation(this.originMerc.x, this.originMerc.y, 0).multiply(this.tmpSceneScaleMat);
      this.camera.projectionMatrix.copy(this.tmpMvp).multiply(this.tmpMat4);
      this.latestMvp.copy(this.camera.projectionMatrix);

      // Exact camera-facing billboard basis vectors in local East(+X), North(+Y), Up(+Z) meters
      if (this.badgeMat?.uniforms) {
        const bearingRad = (((typeof this.map?.getBearing === 'function' ? this.map.getBearing() : 0) || 0) * Math.PI) / 180;
        const pitchRad = (((typeof this.map?.getPitch === 'function' ? this.map.getPitch() : 0) || 0) * Math.PI) / 180;
        const sinB = Math.sin(bearingRad);
        const cosB = Math.cos(bearingRad);
        const sinP = Math.sin(pitchRad);
        const cosP = Math.cos(pitchRad);
        this.badgeMat.uniforms.uCamRight.value.set(cosB, -sinB, 0);
        this.badgeMat.uniforms.uCamUp.value.set(cosP * sinB, cosP * cosB, sinP);
      }

      this.renderer.resetState();
      this.renderer.render(this.scene, this.camera);
    } catch {
      // Avoid console flooding during mid-style teardown
    }
  }

  public onRemove() {
    this.scene.clear();
    const disposeGroup = (grp?: CarMeshGroup) => {
      if (!grp) return;
      grp.body.dispose();
      grp.trim.dispose();
      grp.emissive.dispose();
      grp.shadow.dispose();
      grp.skirt.dispose();
    };
    disposeGroup(this.busStd);
    this.busStdBadgeMesh?.dispose();
    this.busStdTrailMesh?.dispose();
    disposeGroup(this.busArtFront);
    disposeGroup(this.busArtRear);
    this.busArtBellowsMesh?.dispose();
    this.busArtFrontBadgeMesh?.dispose();
    this.busArtRearTrailMesh?.dispose();
    disposeGroup(this.tramFront);
    disposeGroup(this.tramCenter);
    disposeGroup(this.tramRear);
    this.tramBellowsMesh?.dispose();
    this.tramCenterBadgeMesh?.dispose();
    this.tramRearTrailMesh?.dispose();
    this.treeTrunkMesh?.dispose();
    this.treeCanopyMesh?.dispose();
    this.bundle?.dispose();
    this.atlas?.dispose();
    this.shadowTex?.dispose();
    this.skirtTex?.dispose();
    this.trailTex?.dispose();
    this.bodyMat?.dispose();
    this.trimMat?.dispose();
    this.emissiveMat?.dispose();
    this.badgeMat?.dispose();
    this.shadowMat?.dispose();
    this.skirtMat?.dispose();
    this.trailMat?.dispose();
    this.treeTrunkMat?.dispose();
    this.treeCanopyMat?.dispose();
    this.renderer?.dispose();
    this.renderer = null;
    this.map = null;
  }
}
