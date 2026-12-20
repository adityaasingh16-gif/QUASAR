import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  blueprintTo3D,
  CAMPUS_ROOMS,
  CampusRoom,
  CATEGORY_META,
  FLOORS,
  FloorNumber,
  Point2D,
  VERTICAL_CORES,
  WORLD_DEPTH,
  WORLD_WIDTH,
} from '../data/campusData';
import { ComputedRoute } from '../data/wayfinding';
import {
  BuildingViewMode,
  BuildingVisualMode,
  CameraPreset,
} from '../store/useCampusStore';
import {
  createCampusGroundTexture,
  createContactShadowTexture,
  createFloorPlateTexture,
  createParticleSpriteTexture,
  createRealityFloorTexture,
  createRealityGroundTexture,
} from './proceduralTextures';
import { RoomInteriorBuilder } from './roomInteriors';

export interface SceneSyncProps {
  visualMode: BuildingVisualMode;
  buildingMode: BuildingViewMode;
  explodeFactor: number;
  selectedFloor: FloorNumber | null;
  hiddenFloors: FloorNumber[];
  selectedRoomId: string | null;
  hoveredRoomId: string | null;
  activeRoute: ComputedRoute | null;
  routePreviewPlaying: boolean;
  autoOrbit: boolean;
  cameraPreset: CameraPreset;
  cameraTriggerId: number;
  showMarkers: boolean;
  reducedMotion: boolean;
}

export interface HoveredMarkerScreenInfo {
  room: CampusRoom;
  x: number;
  y: number;
}

interface FloorRuntime {
  floor: FloorNumber;
  group: THREE.Group;
  slabMat: THREE.MeshStandardMaterial;
  twinPlateTex: THREE.CanvasTexture;
  realityTileTex: THREE.CanvasTexture;
  exteriorWallMat: THREE.MeshStandardMaterial;
  interiorWallMat: THREE.MeshStandardMaterial;
  mullionMat: THREE.MeshStandardMaterial;
  glassMat: THREE.MeshPhysicalMaterial;
  fasciaMat: THREE.MeshStandardMaterial;
  frontWallGroup: THREE.Group;
  wireframeLines: THREE.LineSegments;
  markerGroup: THREE.Group;
  highlightRing: THREE.LineSegments;
  currentY: number;
  targetY: number;
  currentOpacity: number;
  targetOpacity: number;
}

interface MarkerRuntime {
  room: CampusRoom;
  pinGroup: THREE.Group;
  headMesh: THREE.Mesh;
  ringMesh: THREE.Mesh;
  roomHighlightMesh: THREE.Mesh;
  baseColorHex: number;
}

const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _colorA = new THREE.Color();
const _dummy = new THREE.Object3D();

const FLOOR_SLAB_HEIGHT = 0.34;
const FLOOR_BASE_STEP = 3.35;
const FLOOR_EXPLODE_EXTRA = 3.6;

/**
 * Converts a 2D blueprint polygon (1000 x 700) into an extruded THREE.Shape
 * lying in XZ once rotated by +PI/2 around X (or -PI/2).
 */
function buildFootprintShape(poly: Point2D[]): THREE.Shape {
  const shape = new THREE.Shape();
  poly.forEach((pt, idx) => {
    const p3 = blueprintTo3D(pt.x, pt.y);
    // Shape uses (x, y) -> when rotated -PI/2 around X, shape.y maps to -z!
    // So pass -p3.z as shape Y so after rotateX(-PI/2) it sits cleanly at +p3.z.
    if (idx === 0) shape.moveTo(p3.x, -p3.z);
    else shape.lineTo(p3.x, -p3.z);
  });
  shape.closePath();
  return shape;
}

function normalizeTopPlanarUVs(geo: THREE.BufferGeometry) {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  if (!pos || !uv) return;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    uv.setXY(i, x / WORLD_WIDTH + 0.5, 1 - (z / WORLD_DEPTH + 0.5));
  }
  uv.needsUpdate = true;
}

export class CampusSceneEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private isSoftwareGl: boolean;

  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;

  private hemiLight!: THREE.HemisphereLight;
  private keyLight!: THREE.DirectionalLight;
  private rimLight!: THREE.DirectionalLight;

  private groundMat!: THREE.MeshStandardMaterial;
  private groundTwinTex!: THREE.CanvasTexture;
  private groundRealityTex!: THREE.CanvasTexture;
  private courtyardLawnMesh!: THREE.Mesh;
  private plinthMat!: THREE.MeshStandardMaterial;
  private canopyMat!: THREE.MeshStandardMaterial;

  private floorRuntimes: FloorRuntime[] = [];
  private markerRuntimes: MarkerRuntime[] = [];
  private hitProxies: THREE.Object3D[] = [];
  private roofGroup = new THREE.Group();
  private roofMat!: THREE.MeshStandardMaterial;
  private routeGroup = new THREE.Group();
  private routeCurve: THREE.CatmullRomCurve3 | null = null;
  private routePulses: THREE.Mesh[] = [];
  private routeSignature = '';
  private routeLastExplode = -1;
  private particlesPoints: THREE.Points | null = null;

  private interiorBuilder = new RoomInteriorBuilder();

  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private lastHoverRaycast = 0;
  private pointerDownPos = { x: 0, y: 0 };

  private cameraTargetPos = new THREE.Vector3(36, 26, 38);
  private controlsTargetPos = new THREE.Vector3(2, 9.5, 0);
  private cameraTransitionActive = false;
  private flythroughActive = false;
  private flythroughAngle = 0.6;
  private routePreviewTime = 0;
  private lastTriggerId = -1;

  private state: SceneSyncProps;
  private onSelectRoom: (roomId: string) => void;
  private onHoverRoom: (info: HoveredMarkerScreenInfo | null) => void;
  private onContextLostCallback: () => void;
  private onPreviewFinish: () => void;

  private disposables: { dispose: () => void }[] = [];

  constructor(
    container: HTMLElement,
    initialState: SceneSyncProps,
    callbacks: {
      onSelectRoom: (roomId: string) => void;
      onHoverRoom: (info: HoveredMarkerScreenInfo | null) => void;
      onContextLost: () => void;
      onPreviewFinish: () => void;
    }
  ) {
    this.container = container;
    this.state = initialState;
    this.onSelectRoom = callbacks.onSelectRoom;
    this.onHoverRoom = callbacks.onHoverRoom;
    this.onContextLostCallback = callbacks.onContextLost;
    this.onPreviewFinish = callbacks.onPreviewFinish;

    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setSize(container.clientWidth || 1280, container.clientHeight || 720);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x070a10);
    this.scene.fog = new THREE.FogExp2(0x070a10, 0.0052);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    const envTex = pmrem.fromScene(roomEnv, 0.04).texture;
    this.scene.environment = envTex;
    this.disposables.push(envTex);
    roomEnv.dispose();
    pmrem.dispose();

    const aspect = (container.clientWidth || 1280) / (container.clientHeight || 720);
    this.camera = new THREE.PerspectiveCamera(42, aspect, 0.5, 320);
    this.camera.position.copy(this.cameraTargetPos);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 12;
    this.controls.maxDistance = 105;
    this.controls.maxPolarAngle = Math.PI * 0.485;
    this.controls.target.copy(this.controlsTargetPos);
    this.controls.autoRotate = initialState.autoOrbit && !this.isSoftwareGl;
    this.controls.autoRotateSpeed = 0.55;

    this.controls.addEventListener('start', () => {
      this.cameraTransitionActive = false;
      this.flythroughActive = false;
      if (this.state.routePreviewPlaying) {
        this.onPreviewFinish();
      }
    });

    this.setupLighting();
    this.buildGroundAndCourtyard();
    this.buildAsymmetricSevenFloors();
    this.buildRoofCrown();
    this.buildAmbientParticles();
    this.scene.add(this.routeGroup);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.applySyncProps(initialState);
    this.tick();
  }

  private setupLighting() {
    this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x334155, 1.05);
    this.hemiLight.position.set(0, 65, 0);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff3e0, 2.0);
    this.keyLight.position.set(40, 58, 34);
    if (!this.isSoftwareGl) {
      this.keyLight.castShadow = true;
      this.keyLight.shadow.mapSize.set(2048, 2048);
      this.keyLight.shadow.camera.near = 10;
      this.keyLight.shadow.camera.far = 160;
      const d = 42;
      this.keyLight.shadow.camera.left = -d;
      this.keyLight.shadow.camera.right = d;
      this.keyLight.shadow.camera.top = d;
      this.keyLight.shadow.camera.bottom = -d;
      this.keyLight.shadow.bias = -0.0005;
      this.keyLight.shadow.normalBias = 0.02;
    }
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0x38bdf8, 0.75);
    this.rimLight.position.set(-36, 28, -34);
    this.scene.add(this.rimLight);
  }

  private buildGroundAndCourtyard() {
    const groundGroup = new THREE.Group();
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    this.groundTwinTex = createCampusGroundTexture(maxAniso);
    this.groundRealityTex = createRealityGroundTexture(maxAniso);
    this.disposables.push(this.groundTwinTex, this.groundRealityTex);

    const siteGeo = new THREE.PlaneGeometry(220, 220);
    this.groundMat = new THREE.MeshStandardMaterial({
      map: this.groundRealityTex,
      roughness: 0.88,
      metalness: 0.08,
    });
    const siteMesh = new THREE.Mesh(siteGeo, this.groundMat);
    siteMesh.rotation.x = -Math.PI / 2;
    siteMesh.position.y = -0.04;
    siteMesh.receiveShadow = true;
    groundGroup.add(siteMesh);
    this.disposables.push(siteGeo, this.groundMat);

    // Contact shadow plane under A-Wing + B-Wing footprint
    const shadowTex = createContactShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(54, 40);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    });
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.rotation.x = -Math.PI / 2;
    shadowMesh.position.y = -0.01;
    groundGroup.add(shadowMesh);
    this.disposables.push(shadowTex, shadowGeo, shadowMat);

    // Extruded Ground Plinth matching Ground Floor A-Wing + B-Wing footprint
    const plinthShape = buildFootprintShape(FLOORS[0].footprintPolygon);
    const plinthGeo = new THREE.ExtrudeGeometry(plinthShape, {
      depth: 0.34,
      bevelEnabled: false,
    });
    plinthGeo.rotateX(-Math.PI / 2);
    this.plinthMat = new THREE.MeshStandardMaterial({
      color: 0x6b7280,
      roughness: 0.78,
      metalness: 0.12,
    });
    const plinthMesh = new THREE.Mesh(plinthGeo, this.plinthMat);
    plinthMesh.position.y = 0;
    plinthMesh.receiveShadow = true;
    groundGroup.add(plinthMesh);
    this.disposables.push(plinthGeo, this.plinthMat);

    // Open North-West Quadrangle Courtyard Lawn (framed by A-Wing South & B-Wing East!)
    const lawnCenter = blueprintTo3D(390, 215);
    const lawnGeo = new THREE.BoxGeometry(11.5, 0.14, 12.5);
    const lawnMat = new THREE.MeshStandardMaterial({
      color: 0x2f5e3e,
      roughness: 0.9,
      metalness: 0.02,
    });
    this.courtyardLawnMesh = new THREE.Mesh(lawnGeo, lawnMat);
    this.courtyardLawnMesh.position.set(lawnCenter.x, 0.05, lawnCenter.z);
    this.courtyardLawnMesh.receiveShadow = true;
    groundGroup.add(this.courtyardLawnMesh);
    this.disposables.push(lawnGeo, lawnMat);

    // Ground Floor Entrance Portico Canopy (at South Entrance x: 395..560, y: 630..685)
    const porticoPos = blueprintTo3D(477, 658);
    const canopyGeo = new THREE.BoxGeometry(7.6, 0.32, 3.2);
    this.canopyMat = new THREE.MeshStandardMaterial({
      color: 0xc2410c,
      roughness: 0.42,
      metalness: 0.35,
    });
    const canopy = new THREE.Mesh(canopyGeo, this.canopyMat);
    canopy.position.set(porticoPos.x, 3.25, porticoPos.z);
    canopy.castShadow = !this.isSoftwareGl;
    groundGroup.add(canopy);

    const colGeo = new THREE.CylinderGeometry(0.18, 0.2, 3.2, 12);
    const colMat = new THREE.MeshStandardMaterial({ color: 0xd6d3cd, roughness: 0.65 });
    [-3.2, 3.2].forEach((dx) => {
      const col = new THREE.Mesh(colGeo, colMat);
      col.position.set(porticoPos.x + dx, 1.6, porticoPos.z + 1.15);
      col.castShadow = !this.isSoftwareGl;
      groundGroup.add(col);
    });
    this.disposables.push(canopyGeo, this.canopyMat, colGeo, colMat);

    // Campus Perimeter & Courtyard Trees (InstancedMesh)
    const treeCoords2D: [number, number][] = [
      [310, 145], [465, 145], [310, 290], [465, 290],
      [80, 180], [180, 180], [925, 180], [925, 290],
      [110, 685], [260, 685], [690, 685], [860, 685],
    ];
    const trunkGeo = new THREE.CylinderGeometry(0.15, 0.24, 1.7, 8);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3621, roughness: 0.9 });
    const crownGeo = new THREE.IcosahedronGeometry(1.15, 1);
    const crownMat = new THREE.MeshStandardMaterial({ color: 0x2d6a4f, roughness: 0.8 });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCoords2D.length);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, treeCoords2D.length);
    treeCoords2D.forEach(([x2, y2], i) => {
      const p = blueprintTo3D(x2, y2);
      const s = 0.85 + ((i * 23) % 25) / 100;
      _dummy.position.set(p.x, 0.85 * s, p.z);
      _dummy.scale.set(s, s, s);
      _dummy.rotation.set(0, i * 0.8, 0);
      _dummy.updateMatrix();
      trunks.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(p.x, 2.35 * s, p.z);
      _dummy.scale.set(s * 1.1, s * 0.95, s * 1.1);
      _dummy.updateMatrix();
      crowns.setMatrixAt(i, _dummy.matrix);

      _colorA.setHSL(0.36 + (i % 3) * 0.02, 0.42, 0.26 + (i % 3) * 0.04);
      crowns.setColorAt(i, _colorA);
    });
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
    trunks.computeBoundingSphere();
    crowns.computeBoundingSphere();
    groundGroup.add(trunks, crowns);
    this.disposables.push(trunkGeo, trunkMat, crownGeo, crownMat);

    this.scene.add(groundGroup);
  }

  private buildAsymmetricSevenFloors() {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const realityTileTex = createRealityFloorTexture(maxAniso);
    this.disposables.push(realityTileTex);

    const pinHeadGeo = new THREE.OctahedronGeometry(0.42, 0);
    const pinRingGeo = new THREE.RingGeometry(0.45, 0.65, 24);
    this.disposables.push(pinHeadGeo, pinRingGeo);

    // Shared staircase & railing materials
    const stairMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.72, metalness: 0.15 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.3, metalness: 0.85 });
    const doorFrameMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.6 });
    this.disposables.push(stairMat, railMat, doorFrameMat);

    const wallHeight = FLOOR_BASE_STEP - FLOOR_SLAB_HEIGHT - 0.04;

    for (const floorMeta of FLOORS) {
      const f = floorMeta.floor;
      const floorGroup = new THREE.Group();
      const baseY = 0.34 + f * FLOOR_BASE_STEP;
      floorGroup.position.y = baseY;

      // 1. Extruded Irregular A-Wing + B-Wing Floor Slab
      const shape = buildFootprintShape(floorMeta.footprintPolygon);
      const slabGeo = new THREE.ExtrudeGeometry(shape, {
        depth: FLOOR_SLAB_HEIGHT,
        bevelEnabled: false,
      });
      slabGeo.rotateX(-Math.PI / 2);
      normalizeTopPlanarUVs(slabGeo);

      const twinPlateTex = createFloorPlateTexture(f, maxAniso);
      this.disposables.push(twinPlateTex, slabGeo);

      const slabMat = new THREE.MeshStandardMaterial({
        map: realityTileTex,
        roughness: 0.65,
        metalness: 0.08,
        transparent: true,
        opacity: 1,
      });
      const slabMesh = new THREE.Mesh(slabGeo, slabMat);
      slabMesh.castShadow = !this.isSoftwareGl;
      slabMesh.receiveShadow = true;
      floorGroup.add(slabMesh);
      this.disposables.push(slabMat);

      // Floor Slab Edge Band / Fascia
      const fasciaPoints = floorMeta.footprintPolygon.map((pt) => {
        const p3 = blueprintTo3D(pt.x, pt.y);
        return new THREE.Vector3(p3.x, FLOOR_SLAB_HEIGHT + 0.02, p3.z);
      });
      fasciaPoints.push(fasciaPoints[0].clone());
      const hlRingGeo = new THREE.BufferGeometry().setFromPoints(fasciaPoints);
      const hlRingMat = new THREE.LineBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0,
      });
      const highlightRing = new THREE.Line(hlRingGeo, hlRingMat) as unknown as THREE.LineSegments;
      floorGroup.add(highlightRing);
      this.disposables.push(hlRingGeo, hlRingMat);

      const fasciaMat = new THREE.MeshStandardMaterial({
        color: 0xc2beb6,
        roughness: 0.72,
        metalness: 0.1,
        transparent: true,
        opacity: 1,
      });
      this.disposables.push(fasciaMat);

      // 2. Perimeter Exterior Architectural Walls, Spandrels, Windows & Mullions along polygon edges
      const exteriorWallMat = new THREE.MeshStandardMaterial({
        color: 0xd8d2c7,
        roughness: 0.76,
        metalness: 0.05,
        transparent: true,
        opacity: 1,
      });
      const mullionMat = new THREE.MeshStandardMaterial({
        color: 0x292524,
        roughness: 0.35,
        metalness: 0.72,
      });
      const glassMat = new THREE.MeshPhysicalMaterial({
        color: 0xbae6fd,
        roughness: 0.1,
        metalness: 0.08,
        transmission: this.isSoftwareGl ? 0 : 0.65,
        transparent: true,
        opacity: this.isSoftwareGl ? 0.32 : 0.42,
        ior: 1.5,
        depthWrite: false,
      });
      this.disposables.push(exteriorWallMat, mullionMat, glassMat);

      const frontWallGroup = new THREE.Group();
      const backWallGroup = new THREE.Group();
      const poly = floorMeta.footprintPolygon;

      for (let i = 0; i < poly.length; i++) {
        const a2 = poly[i];
        const b2 = poly[(i + 1) % poly.length];
        const a = blueprintTo3D(a2.x, a2.y);
        const b = blueprintTo3D(b2.x, b2.y);

        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const len = Math.hypot(dx, dz);
        if (len < 0.2) continue;

        const midX = (a.x + b.x) / 2;
        const midZ = (a.z + b.z) / 2;
        const angleY = -Math.atan2(dz, dx);

        // Outward normal check: south-facing or front edges go into frontWallGroup for cutaway
        const isSouthFront = dz < 0 && midZ > 3.0; // Facing +Z viewer
        const targetWallGroup = isSouthFront ? frontWallGroup : backWallGroup;

        // Concrete spandrel parapet wall (bottom 0.95m)
        const spandrelGeo = new THREE.BoxGeometry(len, 0.95, 0.16);
        const spandrel = new THREE.Mesh(spandrelGeo, exteriorWallMat);
        spandrel.position.set(midX, FLOOR_SLAB_HEIGHT + 0.475, midZ);
        spandrel.rotation.y = angleY;
        spandrel.castShadow = !this.isSoftwareGl;
        spandrel.receiveShadow = true;
        targetWallGroup.add(spandrel);

        // Upper concrete beam lintel (top 0.48m)
        const lintelGeo = new THREE.BoxGeometry(len, 0.48, 0.16);
        const lintel = new THREE.Mesh(lintelGeo, fasciaMat);
        lintel.position.set(midX, FLOOR_SLAB_HEIGHT + wallHeight - 0.24, midZ);
        lintel.rotation.y = angleY;
        targetWallGroup.add(lintel);

        // Window glazing band between spandrel and lintel
        const winH = wallHeight - 0.95 - 0.48;
        const winGeo = new THREE.BoxGeometry(len - 0.1, winH, 0.06);
        const winMesh = new THREE.Mesh(winGeo, glassMat);
        winMesh.position.set(midX, FLOOR_SLAB_HEIGHT + 0.95 + winH / 2, midZ);
        winMesh.rotation.y = angleY;
        targetWallGroup.add(winMesh);

        // Vertical architectural mullions every ~2.2m
        const mulCount = Math.max(2, Math.floor(len / 2.2) + 1);
        const mulGeo = new THREE.BoxGeometry(0.1, winH, 0.14);
        for (let m = 0; m < mulCount; m++) {
          const t = mulCount === 1 ? 0.5 : m / (mulCount - 1);
          const mx = a.x + dx * t;
          const mz = a.z + dz * t;
          const mul = new THREE.Mesh(mulGeo, mullionMat);
          mul.position.set(mx, FLOOR_SLAB_HEIGHT + 0.95 + winH / 2, mz);
          mul.rotation.y = angleY;
          targetWallGroup.add(mul);
        }

        this.disposables.push(spandrelGeo, lintelGeo, winGeo, mulGeo);
      }
      floorGroup.add(backWallGroup, frontWallGroup);

      // 3. Architectural Wireframe Outline (visible in Wireframe / Twin modes)
      const edgesGeo = new THREE.EdgesGeometry(slabGeo, 18);
      const wireMat = new THREE.LineBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0,
      });
      const wireframeLines = new THREE.LineSegments(edgesGeo, wireMat);
      floorGroup.add(wireframeLines);
      this.disposables.push(edgesGeo, wireMat);

      // 4. Interior Room Partition Walls (with Doorways), Realistic Furniture & Staircases
      const interiorWallMat = new THREE.MeshStandardMaterial({
        color: 0xe6e1d8,
        roughness: 0.82,
        metalness: 0.02,
        transparent: true,
        opacity: 1,
      });
      this.disposables.push(interiorWallMat);

      const rooms = CAMPUS_ROOMS.filter((r) => r.floor === f);
      const partitionHeight = 1.75; // Architectural dollhouse/cutaway interior wall height so furnishings read clearly!
      const wallThick = 0.09;

      for (const room of rooms) {
        const { x, z, w, d } = room.pos3D;
        const facing = room.rect2D.facing ?? 'south';
        const roomGroup = new THREE.Group();

        // Build 3 solid partition walls + 1 corridor wall with doorway gap
        const buildWallSeg = (
          sx: number,
          sz: number,
          sw: number,
          sd: number,
          hasDoor: boolean
        ) => {
          if (!hasDoor) {
            const g = new THREE.BoxGeometry(sw, partitionHeight, sd);
            const m = new THREE.Mesh(g, interiorWallMat);
            m.position.set(sx, FLOOR_SLAB_HEIGHT + partitionHeight / 2, sz);
            roomGroup.add(m);
            this.disposables.push(g);
          } else {
            // Split wall left & right of 1.05m doorway
            const isHorizontal = sw > sd;
            const span = isHorizontal ? sw : sd;
            const doorW = Math.min(1.05, span * 0.36);
            const wingLen = (span - doorW) / 2;
            if (wingLen > 0.15) {
              const g1 = new THREE.BoxGeometry(
                isHorizontal ? wingLen : sw,
                partitionHeight,
                isHorizontal ? sd : wingLen
              );
              const offset = (wingLen + doorW) / 2;
              const m1 = new THREE.Mesh(g1, interiorWallMat);
              m1.position.set(
                sx - (isHorizontal ? offset : 0),
                FLOOR_SLAB_HEIGHT + partitionHeight / 2,
                sz - (isHorizontal ? 0 : offset)
              );
              const m2 = new THREE.Mesh(g1, interiorWallMat);
              m2.position.set(
                sx + (isHorizontal ? offset : 0),
                FLOOR_SLAB_HEIGHT + partitionHeight / 2,
                sz + (isHorizontal ? 0 : offset)
              );
              roomGroup.add(m1, m2);
              this.disposables.push(g1);
            }
            // Door frame lintel & wooden door leaf ajar
            const doorLeafGeo = new THREE.BoxGeometry(
              isHorizontal ? 0.06 : doorW * 0.85,
              partitionHeight * 0.9,
              isHorizontal ? doorW * 0.85 : 0.06
            );
            const doorLeaf = new THREE.Mesh(doorLeafGeo, doorFrameMat);
            doorLeaf.position.set(sx - (isHorizontal ? doorW * 0.38 : 0), FLOOR_SLAB_HEIGHT + partitionHeight * 0.45, sz + (isHorizontal ? 0.35 : 0));
            roomGroup.add(doorLeaf);
            this.disposables.push(doorLeafGeo);
          }
        };

        buildWallSeg(x, z - d / 2, w, wallThick, facing === 'north');
        buildWallSeg(x, z + d / 2, w, wallThick, facing === 'south');
        buildWallSeg(x - w / 2, z, wallThick, d, facing === 'west');
        buildWallSeg(x + w / 2, z, wallThick, d, facing === 'east');

        // Realistic room interior furniture grounded flush at FLOOR_SLAB_HEIGHT
        const interiorFurniture = this.interiorBuilder.buildRoomInterior(room, FLOOR_SLAB_HEIGHT);
        roomGroup.add(interiorFurniture);
        floorGroup.add(roomGroup);
      }

      // Realistic Vertical Circulation Cores (Stepped Staircase Flights + Metal Railings & Lift Shaft)
      for (const core of VERTICAL_CORES) {
        if (core.type === 'lift') {
          const shaftGeo = new THREE.BoxGeometry(1.5, wallHeight * 0.95, 1.5);
          const shaftMat = new THREE.MeshStandardMaterial({
            color: 0x334155,
            roughness: 0.45,
            metalness: 0.6,
            transparent: true,
            opacity: 0.72,
          });
          const shaft = new THREE.Mesh(shaftGeo, shaftMat);
          shaft.position.set(core.pos3D.x, FLOOR_SLAB_HEIGHT + (wallHeight * 0.95) / 2, core.pos3D.z);
          floorGroup.add(shaft);
          this.disposables.push(shaftGeo, shaftMat);
        } else {
          // Multi-step concrete staircase flight + metallic handrail
          const stairGroup = new THREE.Group();
          stairGroup.position.set(core.pos3D.x, FLOOR_SLAB_HEIGHT, core.pos3D.z);
          const stepCount = 8;
          const stepGeo = new THREE.BoxGeometry(1.3, 0.2, 0.28);
          for (let s = 0; s < stepCount; s++) {
            const step = new THREE.Mesh(stepGeo, stairMat);
            step.position.set(0, 0.1 + s * (wallHeight / stepCount), -0.9 + s * 0.24);
            stairGroup.add(step);
          }
          const railGeo = new THREE.BoxGeometry(0.06, 0.06, 2.2);
          const rail = new THREE.Mesh(railGeo, railMat);
          rail.position.set(0.62, wallHeight * 0.55, 0);
          rail.rotation.x = -0.68;
          stairGroup.add(rail);
          floorGroup.add(stairGroup);
          this.disposables.push(stepGeo, railGeo);
        }
      }

      // 5. Interactive Room Click Proxies (Always active in both Reality & Digital Twin modes!) + Digital Twin Beacons
      const markerGroup = new THREE.Group();
      for (const room of rooms) {
        const catMeta = CATEGORY_META[room.category];

        // Subtle floor selection highlight pad inside room
        const hlGeo = new THREE.PlaneGeometry(room.pos3D.w - 0.15, room.pos3D.d - 0.15);
        const hlMat = new THREE.MeshBasicMaterial({
          color: catMeta.hex,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const roomHighlightMesh = new THREE.Mesh(hlGeo, hlMat);
        roomHighlightMesh.rotation.x = -Math.PI / 2;
        roomHighlightMesh.position.set(room.pos3D.x, FLOOR_SLAB_HEIGHT + 0.03, room.pos3D.z);
        floorGroup.add(roomHighlightMesh);

        // Raycast hit proxy covering the room's 3D space (Layer 1)
        const hitGeo = new THREE.BoxGeometry(room.pos3D.w, 1.9, room.pos3D.d);
        const hitMat = new THREE.MeshBasicMaterial({ visible: false });
        const hitProxy = new THREE.Mesh(hitGeo, hitMat);
        hitProxy.position.set(room.pos3D.x, FLOOR_SLAB_HEIGHT + 0.95, room.pos3D.z);
        hitProxy.layers.set(1);
        hitProxy.userData.roomId = room.id;
        floorGroup.add(hitProxy);
        this.hitProxies.push(hitProxy);

        // Futuristic Digital Twin Beacon Marker
        const pinGroup = new THREE.Group();
        pinGroup.position.set(room.pos3D.x, FLOOR_SLAB_HEIGHT + 2.0, room.pos3D.z);

        const headMat = new THREE.MeshStandardMaterial({
          color: catMeta.hex,
          emissive: catMeta.hex,
          emissiveIntensity: 0.6,
          roughness: 0.25,
          metalness: 0.65,
        });
        const headMesh = new THREE.Mesh(pinHeadGeo, headMat);
        pinGroup.add(headMesh);

        const ringMat = new THREE.MeshBasicMaterial({
          color: catMeta.hex,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.7,
        });
        const ringMesh = new THREE.Mesh(pinRingGeo, ringMat);
        ringMesh.rotation.x = -Math.PI / 2;
        ringMesh.position.y = -0.65;
        pinGroup.add(ringMesh);

        markerGroup.add(pinGroup);
        this.markerRuntimes.push({
          room,
          pinGroup,
          headMesh,
          ringMesh,
          roomHighlightMesh,
          baseColorHex: catMeta.hex,
        });
        this.disposables.push(hlGeo, hlMat, hitGeo, hitMat, headMat, ringMat);
      }
      floorGroup.add(markerGroup);

      this.scene.add(floorGroup);
      this.floorRuntimes.push({
        floor: f,
        group: floorGroup,
        slabMat,
        twinPlateTex,
        realityTileTex,
        exteriorWallMat,
        interiorWallMat,
        mullionMat,
        glassMat,
        fasciaMat,
        frontWallGroup,
        wireframeLines,
        markerGroup,
        highlightRing,
        currentY: baseY,
        targetY: baseY,
        currentOpacity: 1,
        targetOpacity: 1,
      });
    }
  }

  private buildRoofCrown() {
    const baseRoofY = 0.34 + FLOORS.length * FLOOR_BASE_STEP;
    this.roofGroup.position.y = baseRoofY;

    // Extruded roof slab conforming strictly to Level 6's irregular A-Wing + B-Wing footprint
    const roofShape = buildFootprintShape(FLOORS[6].footprintPolygon);
    const roofGeo = new THREE.ExtrudeGeometry(roofShape, {
      depth: 0.42,
      bevelEnabled: false,
    });
    roofGeo.rotateX(-Math.PI / 2);

    this.roofMat = new THREE.MeshStandardMaterial({
      color: 0xb8b2a8,
      roughness: 0.82,
      metalness: 0.08,
    });
    const roofDeck = new THREE.Mesh(roofGeo, this.roofMat);
    roofDeck.castShadow = !this.isSoftwareGl;
    roofDeck.receiveShadow = true;
    this.roofGroup.add(roofDeck);

    // Lift Overrun & Staircase Headroom Penthouse positioned over Central Core
    const liftPos = blueprintTo3D(580, 458);
    const pentGeo = new THREE.BoxGeometry(5.5, 2.2, 4.0);
    const pentMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.7 });
    const pent = new THREE.Mesh(pentGeo, pentMat);
    pent.position.set(liftPos.x, 1.5, liftPos.z);
    this.roofGroup.add(pent);

    // Solar photovoltaic canopy panels on B-Wing roof
    const bWingPos = blueprintTo3D(707, 230);
    const solarGeo = new THREE.BoxGeometry(7.2, 0.14, 9.5);
    const solarMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.22,
      metalness: 0.85,
    });
    const solar = new THREE.Mesh(solarGeo, solarMat);
    solar.position.set(bWingPos.x, 0.95, bWingPos.z);
    solar.rotation.z = 0.08;
    this.roofGroup.add(solar);

    this.disposables.push(roofGeo, this.roofMat, pentGeo, pentMat, solarGeo, solarMat);
    this.scene.add(this.roofGroup);
  }

  private buildAmbientParticles() {
    const count = 180;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 95;
      positions[i * 3 + 1] = Math.random() * 44 + 1;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 80;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const sprite = createParticleSpriteTexture();
    const mat = new THREE.PointsMaterial({
      size: 0.38,
      map: sprite,
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.particlesPoints = new THREE.Points(geo, mat);
    this.scene.add(this.particlesPoints);
    this.disposables.push(geo, sprite, mat);
  }

  private getTargetFloorY(floor: FloorNumber, explode: number): number {
    return 0.34 + floor * (FLOOR_BASE_STEP + explode * FLOOR_EXPLODE_EXTRA);
  }

  private rebuildRouteGeometry(route: ComputedRoute | null, explode: number) {
    while (this.routeGroup.children.length > 0) {
      const child = this.routeGroup.children[0];
      this.routeGroup.remove(child);
      if ((child as THREE.Mesh).geometry) (child as THREE.Mesh).geometry.dispose();
      const mat = (child as THREE.Mesh).material;
      if (mat && !Array.isArray(mat)) mat.dispose();
    }
    this.routePulses = [];
    this.routeCurve = null;

    if (!route || route.waypoints.length < 2) return;

    const pts = route.waypoints.map((wp) => {
      const fy = this.getTargetFloorY(wp.floor, explode);
      return new THREE.Vector3(wp.x3D, fy + FLOOR_SLAB_HEIGHT + 0.72, wp.z3D);
    });

    this.routeCurve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.12);
    const tubeGeo = new THREE.TubeGeometry(this.routeCurve, Math.max(72, pts.length * 16), 0.16, 10, false);
    const tubeMat = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x06b6d4,
      emissiveIntensity: 0.9,
      roughness: 0.25,
      metalness: 0.4,
      transparent: true,
      opacity: 0.92,
    });
    this.routeGroup.add(new THREE.Mesh(tubeGeo, tubeMat));

    const ringGeo = new THREE.RingGeometry(0.7, 1.0, 32);
    const startMat = new THREE.MeshBasicMaterial({ color: 0xf97316, side: THREE.DoubleSide });
    const startRing = new THREE.Mesh(ringGeo, startMat);
    startRing.rotation.x = -Math.PI / 2;
    startRing.position.copy(pts[0]).setY(pts[0].y - 0.35);
    this.routeGroup.add(startRing);

    const endMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide });
    const endRing = new THREE.Mesh(ringGeo.clone(), endMat);
    endRing.rotation.x = -Math.PI / 2;
    endRing.position.copy(pts[pts.length - 1]).setY(pts[pts.length - 1].y - 0.35);
    this.routeGroup.add(endRing);

    const pulseGeo = new THREE.SphereGeometry(0.28, 12, 12);
    const pulseMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (let i = 0; i < 6; i++) {
      const pulse = new THREE.Mesh(pulseGeo, pulseMat);
      this.routeGroup.add(pulse);
      this.routePulses.push(pulse);
    }
  }

  public applySyncProps(next: SceneSyncProps) {
    const prevExplode = this.state.explodeFactor;
    const prevRoute = this.state.activeRoute;
    const prevPreview = this.state.routePreviewPlaying;
    this.state = next;

    const isReality = next.visualMode === 'reality';

    // Update Atmosphere & Ground Theme without altering underlying building geometry
    if (isReality) {
      this.scene.background = new THREE.Color(0xcbd5e1);
      this.scene.fog = new THREE.FogExp2(0xcbd5e1, 0.0038);
      this.hemiLight.color.setHex(0xeef6ff);
      this.hemiLight.groundColor.setHex(0x6b7280);
      this.hemiLight.intensity = 1.25;
      this.keyLight.color.setHex(0xfff4e0);
      this.keyLight.intensity = 2.15;
      this.rimLight.intensity = 0.35;
      this.groundMat.map = this.groundRealityTex;
      this.groundMat.needsUpdate = true;
      this.courtyardLawnMesh.visible = true;
      this.plinthMat.color.setHex(0x6b7280);
      this.canopyMat.color.setHex(0xc2410c);
      this.roofMat.color.setHex(0xb8b2a8);
    } else {
      this.scene.background = new THREE.Color(0x070a10);
      this.scene.fog = new THREE.FogExp2(0x070a10, 0.0052);
      this.hemiLight.color.setHex(0xcbd5e1);
      this.hemiLight.groundColor.setHex(0x1e293b);
      this.hemiLight.intensity = 0.85;
      this.keyLight.color.setHex(0xfff4e6);
      this.keyLight.intensity = 1.7;
      this.rimLight.intensity = 0.95;
      this.groundMat.map = this.groundTwinTex;
      this.groundMat.needsUpdate = true;
      this.courtyardLawnMesh.visible = false;
      this.plinthMat.color.setHex(0x131a27);
      this.canopyMat.color.setHex(0xf97316);
      this.roofMat.color.setHex(0x1e293b);
    }

    if (this.particlesPoints) {
      this.particlesPoints.visible = !isReality;
    }

    this.controls.autoRotate = next.autoOrbit && !this.isSoftwareGl && !next.routePreviewPlaying;

    const effectiveExplode =
      next.buildingMode === 'exploded'
        ? Math.max(0.25, next.explodeFactor)
        : next.buildingMode === 'individual'
        ? 0.2
        : 0;

    for (const rt of this.floorRuntimes) {
      const isHidden = next.hiddenFloors.includes(rt.floor);
      const isSelected = next.selectedFloor === rt.floor;

      rt.targetY = this.getTargetFloorY(rt.floor, effectiveExplode);

      if (isHidden) {
        rt.group.visible = false;
      } else if (next.buildingMode === 'individual' && next.selectedFloor !== null) {
        rt.group.visible = rt.floor <= next.selectedFloor;
        rt.targetOpacity = isSelected ? 1 : 0.14;
      } else {
        rt.group.visible = true;
        rt.targetOpacity =
          next.buildingMode === 'transparent' ? 0.34 : next.buildingMode === 'wireframe' ? 0.24 : 1;
      }

      // Material finish swap (Reality vs Digital Twin) on identical geometry
      rt.slabMat.map = isReality ? rt.realityTileTex : rt.twinPlateTex;
      rt.slabMat.needsUpdate = true;

      if (isReality) {
        rt.exteriorWallMat.color.setHex(0xd8d2c7);
        rt.fasciaMat.color.setHex(0xbab4a9);
        rt.interiorWallMat.color.setHex(0xe8e3da);
        rt.mullionMat.color.setHex(0x292524);
      } else {
        rt.exteriorWallMat.color.setHex(0x1e293b);
        rt.fasciaMat.color.setHex(0x334155);
        rt.interiorWallMat.color.setHex(0x334155);
        rt.mullionMat.color.setHex(0x475569);
      }

      // Section Cutaway or Individual floor hides front/south facade wall to expose room interiors
      rt.frontWallGroup.visible =
        next.buildingMode !== 'cutaway' && next.buildingMode !== 'individual';

      const wireMat = rt.wireframeLines.material as THREE.LineBasicMaterial;
      wireMat.opacity =
        next.buildingMode === 'wireframe' ? 0.85 : !isReality ? 0.22 : 0;

      // In Reality mode, hide floating futuristic markers unless Digital Twin mode is active
      const showFloorMarkers =
        !isReality &&
        next.showMarkers &&
        !isHidden &&
        (next.selectedFloor === null || isSelected || next.buildingMode === 'exploded');
      rt.markerGroup.visible = showFloorMarkers;

      const hlMat = rt.highlightRing.material as THREE.LineBasicMaterial;
      hlMat.opacity = isSelected ? 0.95 : 0;
    }

    // Roof visibility (hidden in cutaway/individual so top floor interior rooms are completely visible)
    this.roofGroup.visible =
      next.buildingMode !== 'individual' &&
      next.buildingMode !== 'cutaway' &&
      next.hiddenFloors.length === 0;

    // Route visualization
    const sig = next.activeRoute
      ? `${next.activeRoute.from.id}->${next.activeRoute.to.id}:${next.activeRoute.mode}`
      : '';
    if (
      sig !== this.routeSignature ||
      Math.abs(effectiveExplode - this.routeLastExplode) > 0.01 ||
      prevRoute !== next.activeRoute ||
      prevExplode !== next.explodeFactor
    ) {
      this.routeSignature = sig;
      this.routeLastExplode = effectiveExplode;
      this.rebuildRouteGeometry(next.activeRoute, effectiveExplode);
    }

    if (next.routePreviewPlaying && !prevPreview) {
      this.routePreviewTime = 0;
      this.cameraTransitionActive = false;
      this.flythroughActive = false;
    }

    if (next.cameraTriggerId !== this.lastTriggerId) {
      this.lastTriggerId = next.cameraTriggerId;
      this.scheduleCameraTransition(next, effectiveExplode);
    }
  }

  private scheduleCameraTransition(next: SceneSyncProps, effectiveExplode: number) {
    if (next.cameraPreset === 'flythrough') {
      this.flythroughActive = true;
      this.cameraTransitionActive = false;
      return;
    }
    this.flythroughActive = false;

    const midY = this.getTargetFloorY(3, effectiveExplode);
    const focusFloorY =
      next.selectedFloor !== null ? this.getTargetFloorY(next.selectedFloor, effectiveExplode) + 1.2 : midY;

    const selectedRoom = next.selectedRoomId
      ? CAMPUS_ROOMS.find((r) => r.id === next.selectedRoomId)
      : null;

    if (selectedRoom && next.buildingMode === 'individual') {
      const ry = this.getTargetFloorY(selectedRoom.floor, effectiveExplode) + 1.2;
      this.controlsTargetPos.set(selectedRoom.pos3D.x, ry, selectedRoom.pos3D.z);
      this.cameraTargetPos.set(selectedRoom.pos3D.x + 11, ry + 11, selectedRoom.pos3D.z + 14);
      this.cameraTransitionActive = true;
      return;
    }

    switch (next.cameraPreset) {
      case 'top':
        this.controlsTargetPos.set(2, focusFloorY, 0);
        this.cameraTargetPos.set(2, focusFloorY + 52, 0.5);
        break;
      case 'front':
        this.controlsTargetPos.set(2, focusFloorY, 0);
        this.cameraTargetPos.set(2, focusFloorY + 5, 52);
        break;
      case 'side':
        this.controlsTargetPos.set(2, focusFloorY, 0);
        this.cameraTargetPos.set(58, focusFloorY + 6, 0);
        break;
      case 'reset':
      case 'isometric':
      default:
        if (next.selectedFloor !== null && next.buildingMode === 'individual') {
          this.controlsTargetPos.set(2, focusFloorY, 0);
          this.cameraTargetPos.set(24, focusFloorY + 18, 28);
        } else {
          this.controlsTargetPos.set(2, midY, 0);
          this.cameraTargetPos.set(36, midY + 19, 38);
        }
        break;
    }
    this.cameraTransitionActive = true;
  }

  private bindEvents() {
    const dom = this.renderer.domElement;

    const onResize = () => {
      if (this.disposed) return;
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    };

    const updatePointer = (clientX: number, clientY: number) => {
      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerMove = (e: PointerEvent) => {
      updatePointer(e.clientX, e.clientY);
      const now = performance.now();
      if (now - this.lastHoverRaycast < 45) return;
      this.lastHoverRaycast = now;

      this.raycaster.layers.set(1);
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const visibleProxies = this.hitProxies.filter((p) => {
        let curr: THREE.Object3D | null = p;
        while (curr) {
          if (!curr.visible) return false;
          curr = curr.parent;
        }
        return true;
      });
      const hits = this.raycaster.intersectObjects(visibleProxies, false);
      if (hits.length > 0) {
        const roomId = hits[0].object.userData.roomId as string;
        const room = CAMPUS_ROOMS.find((r) => r.id === roomId);
        if (room) {
          dom.style.cursor = 'pointer';
          hits[0].object.getWorldPosition(_vec3A);
          _vec3A.project(this.camera);
          const rect = dom.getBoundingClientRect();
          const sx = ((_vec3A.x + 1) / 2) * rect.width;
          const sy = ((-_vec3A.y + 1) / 2) * rect.height;
          this.onHoverRoom({ room, x: sx, y: sy });
          return;
        }
      }
      dom.style.cursor = 'grab';
      this.onHoverRoom(null);
    };

    const onPointerDown = (e: PointerEvent) => {
      this.pointerDownPos.x = e.clientX;
      this.pointerDownPos.y = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      const dx = e.clientX - this.pointerDownPos.x;
      const dy = e.clientY - this.pointerDownPos.y;
      if (Math.hypot(dx, dy) > 6) return;

      updatePointer(e.clientX, e.clientY);
      this.raycaster.layers.set(1);
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const visibleProxies = this.hitProxies.filter((p) => {
        let curr: THREE.Object3D | null = p;
        while (curr) {
          if (!curr.visible) return false;
          curr = curr.parent;
        }
        return true;
      });
      const hits = this.raycaster.intersectObjects(visibleProxies, false);
      if (hits.length > 0) {
        const roomId = hits[0].object.userData.roomId as string;
        if (roomId) {
          this.onSelectRoom(roomId);
        }
      }
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      this.onContextLostCallback();
    };

    window.addEventListener('resize', onResize);
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('webglcontextlost', onContextLost);

    this.disposables.push({
      dispose: () => {
        window.removeEventListener('resize', onResize);
        dom.removeEventListener('pointermove', onPointerMove);
        dom.removeEventListener('pointerdown', onPointerDown);
        dom.removeEventListener('pointerup', onPointerUp);
        dom.removeEventListener('webglcontextlost', onContextLost);
      },
    });
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (status === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = () => {
    if (this.disposed) return;

    const delta = Math.min(this.clock.getDelta(), 0.1);
    const elapsed = this.clock.getElapsedTime();
    const dampSpeed = this.state.reducedMotion ? 40 : 6.5;

    for (const rt of this.floorRuntimes) {
      rt.currentY = THREE.MathUtils.damp(rt.currentY, rt.targetY, dampSpeed, delta);
      rt.group.position.y = rt.currentY;

      rt.currentOpacity = THREE.MathUtils.damp(rt.currentOpacity, rt.targetOpacity, dampSpeed, delta);
      rt.slabMat.opacity = rt.currentOpacity;
      rt.exteriorWallMat.opacity = rt.currentOpacity;
      rt.interiorWallMat.opacity = rt.currentOpacity;
      rt.fasciaMat.opacity = rt.currentOpacity;
      const baseGlass = this.isSoftwareGl ? 0.32 : 0.42;
      rt.glassMat.opacity = Math.min(rt.currentOpacity, baseGlass);
    }

    const targetRoofY = this.getTargetFloorY(6, this.routeLastExplode) + FLOOR_BASE_STEP;
    this.roofGroup.position.y = THREE.MathUtils.damp(this.roofGroup.position.y, targetRoofY, dampSpeed, delta);

    for (const mk of this.markerRuntimes) {
      const isSelected = mk.room.id === this.state.selectedRoomId;
      const isHovered = mk.room.id === this.state.hoveredRoomId;

      // Room floor highlight pad works in BOTH Architectural Reality & Digital Twin modes!
      const hlMat = mk.roomHighlightMesh.material as THREE.MeshBasicMaterial;
      const targetPadOpacity = isSelected ? 0.5 : isHovered ? 0.28 : 0;
      hlMat.opacity = THREE.MathUtils.damp(hlMat.opacity, targetPadOpacity, 12, delta);
      if (isSelected) hlMat.color.setHex(0xf97316);
      else hlMat.color.setHex(mk.baseColorHex);

      const targetScale = isSelected ? 1.5 : isHovered ? 1.3 : 1.0;
      const bob = this.state.reducedMotion ? 0 : Math.sin(elapsed * 2.4 + mk.room.pos3D.x) * 0.1;
      mk.pinGroup.position.y = FLOOR_SLAB_HEIGHT + 2.0 + bob + (isSelected ? 0.4 : 0);
      mk.headMesh.rotation.y += delta * (isSelected ? 2.4 : 0.8);
      mk.headMesh.scale.setScalar(
        THREE.MathUtils.damp(mk.headMesh.scale.x, targetScale, 10, delta)
      );

      const mat = mk.headMesh.material as THREE.MeshStandardMaterial;
      if (isSelected) {
        mat.color.setHex(0x22d3ee);
        mat.emissive.setHex(0x22d3ee);
        mat.emissiveIntensity = 1.1;
      } else {
        mat.color.setHex(mk.baseColorHex);
        mat.emissive.setHex(mk.baseColorHex);
        mat.emissiveIntensity = isHovered ? 0.9 : 0.55;
      }
    }

    if (this.routeCurve && this.routePulses.length > 0) {
      const n = this.routePulses.length;
      for (let i = 0; i < n; i++) {
        const t = ((elapsed * 0.22 + i / n) % 1 + 1) % 1;
        this.routeCurve.getPointAt(t, _vec3A);
        this.routePulses[i].position.copy(_vec3A);
      }
    }

    if (this.state.routePreviewPlaying && this.routeCurve) {
      this.routePreviewTime += delta * 0.16;
      const t = Math.min(1, this.routePreviewTime);
      this.routeCurve.getPointAt(t, _vec3A);
      _vec3B.set(_vec3A.x + 11, _vec3A.y + 9, _vec3A.z + 13);
      this.camera.position.lerp(_vec3B, 1 - Math.exp(-4 * delta));
      this.controls.target.lerp(_vec3A, 1 - Math.exp(-5 * delta));
      if (t >= 1) {
        this.onPreviewFinish();
      }
    } else if (this.flythroughActive && !this.state.reducedMotion) {
      this.flythroughAngle += delta * 0.24;
      const radius = 44;
      const targetY = 12 + Math.sin(this.flythroughAngle * 1.4) * 6;
      _vec3A.set(Math.cos(this.flythroughAngle) * radius, targetY + 9, Math.sin(this.flythroughAngle) * radius);
      this.camera.position.lerp(_vec3A, 1 - Math.exp(-3 * delta));
      _vec3B.set(2, targetY * 0.7, 0);
      this.controls.target.lerp(_vec3B, 1 - Math.exp(-4 * delta));
    } else if (this.cameraTransitionActive) {
      const k = this.state.reducedMotion ? 40 : 5.2;
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, this.cameraTargetPos.x, k, delta);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, this.cameraTargetPos.y, k, delta);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, this.cameraTargetPos.z, k, delta);

      this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, this.controlsTargetPos.x, k, delta);
      this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, this.controlsTargetPos.y, k, delta);
      this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, this.controlsTargetPos.z, k, delta);

      if (
        this.camera.position.distanceTo(this.cameraTargetPos) < 0.15 &&
        this.controls.target.distanceTo(this.controlsTargetPos) < 0.1
      ) {
        this.cameraTransitionActive = false;
      }
    }

    if (this.particlesPoints && this.particlesPoints.visible && !this.state.reducedMotion) {
      this.particlesPoints.rotation.y = elapsed * 0.015;
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.controls.dispose();
    this.interiorBuilder.dispose();

    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables = [];

    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
