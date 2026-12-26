import * as THREE from 'three';
import Phaser from 'phaser';
import {
  GAME_WIDTH, GAME_HEIGHT, MAP_OFFSET_X, MAP_OFFSET_Y,
  MAP_WIDTH, MAP_HEIGHT, TILE_SIZE, GRID_COLS, GRID_ROWS, IS_MOBILE,
} from '../core/Constants';
import { GridMap, TileType } from '../core/GridMap';
import { eventBus } from '../core/EventBus';
import { VoxelFactory } from './VoxelFactory';
import { ENEMY_FRAME_COUNTS } from '../scenes/BootScene';
import type { EnemyInstance } from '../entities/enemies/EnemyData';
import type { TowerInstance } from '../entities/towers/TowerEntity';
import type { TroopInstance, TroopProjectile } from '../systems/combat/TroopSystem';
import type { Projectile } from '../systems/combat/DefenseSystem';

export type CameraMode = 'aerial' | 'free' | 'fpv';

export type FpvTarget =
  | { kind: 'enemy'; id: string }
  | { kind: 'troop'; id: string }
  | { kind: 'tower'; gridX: number; gridY: number };

export interface RangeInfo {
  worldX: number;
  worldY: number;
  radiusTiles: number;
  color: number;
}

export interface PreviewInfo {
  texKey: string;
  gridX: number;
  gridY: number;
  radiusTiles: number;
  color: number;
  scale?: number;
}

export interface Scene3DState {
  enemies: EnemyInstance[];
  towers: TowerInstance[];
  troops: TroopInstance[];
  projectiles: Projectile[];
  troopProjectiles: TroopProjectile[];
  ranges: RangeInfo[];
}

export interface Renderer3DHooks {
  canToggle: () => boolean;
  onModeChanged: (mode: CameraMode) => void;
}

const PROJ_COLORS: Record<string, number> = {
  tower_arrow: 0xffdd44,
  tower_cannon: 0xff6600,
  tower_antiair: 0x44ccff,
  tower_magic: 0xcc44ff,
};

const THEME_SKY: Record<string, number> = {
  prairie: 0x6fa3d8, forest: 0x46758a, mountain: 0x8c9bb0, abyss: 0x150d28,
  chaos: 0x3a1414, desert: 0xd8b878, cave: 0x1c1c2c, jungle: 0x3a6a50,
};

const BUILDABLE_TINTS: Record<string, [number, number, number]> = {
  prairie: [0.63, 1, 0.82], forest: [0.68, 0.95, 0.89], mountain: [0.72, 0.89, 1],
  abyss: [0.84, 0.72, 1], chaos: [1, 0.72, 0.75], desert: [0.82, 0.91, 0.68],
  cave: [0.66, 0.89, 1], jungle: [0.70, 1, 0.73],
};

const AERIAL_BG = 0x10101e;
const SHEAR_K = 0.55;
const WALK_FPS = 6;

interface EnemyView {
  mesh: THREE.Mesh;
  mat: THREE.MeshLambertMaterial;
  frameCount: number;
  frameTimer: number;
  frame: number;
  texKey: string;
  lastX: number;
  lastZ: number;
  yaw: number;
  flash: number;
  hpGroup: THREE.Group;
  hpFill: THREE.Mesh;
  hpMat: THREE.MeshBasicMaterial;
}

interface SimpleView {
  mesh: THREE.Mesh;
  mat: THREE.MeshLambertMaterial;
  texKey: string;
  yaw: number;
}

interface Burst {
  meshes: THREE.Mesh[];
  vels: THREE.Vector3[];
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

interface RangeView {
  group: THREE.Group;
  ringMat: THREE.MeshBasicMaterial;
  discMat: THREE.MeshBasicMaterial;
}

export class Renderer3D {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private aerialCam: THREE.OrthographicCamera;
  private freeCam: THREE.PerspectiveCamera;
  private canvas3d: HTMLCanvasElement;
  private phaserCanvas: HTMLCanvasElement;
  private voxels: VoxelFactory;
  private hooks: Renderer3DHooks;

  private mode: CameraMode = 'aerial';
  private fpvTarget: FpvTarget | null = null;
  private fpvLookPoint: THREE.Vector3 | null = null;
  private fpvIdleYaw = 0;
  private visible = true;
  private skyColor = THEME_SKY.prairie;

  private terrain: THREE.Group | null = null;
  private terrainResources = new Set<THREE.BufferGeometry | THREE.Material>();
  private buildGuides: THREE.LineSegments | null = null;
  private enemyViews: Map<string, EnemyView> = new Map();
  private towerViews: Map<string, SimpleView> = new Map();
  private troopViews: Map<string, SimpleView> = new Map();
  private projViews: Map<string, { mesh: THREE.Mesh; color: number }> = new Map();
  private troopProjViews: Map<string, THREE.Mesh> = new Map();
  private bursts: Burst[] = [];
  private rangePool: RangeView[] = [];

  private previewMesh: THREE.Mesh | null = null;
  private previewMat: THREE.MeshLambertMaterial | null = null;
  private previewTexKey: string | null = null;
  private previewInfo: PreviewInfo | null = null;

  private keys: Set<string> = new Set();
  private dragging = false;
  private lastMouse = { x: 0, y: 0 };
  private camYaw = 0;
  private camPitch = -0.45;

  private raycaster = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private sphereGeom = new THREE.SphereGeometry(1, 10, 8);
  private cubeGeom = new THREE.BoxGeometry(0.08, 0.08, 0.08);
  private ringGeom = new THREE.RingGeometry(0.94, 1, 48);
  private discGeom = new THREE.CircleGeometry(0.94, 48);
  private hpBgGeom = new THREE.PlaneGeometry(0.9, 0.12);
  private hpFillGeom = new THREE.PlaneGeometry(0.84, 0.07);
  private hpBgMat = new THREE.MeshBasicMaterial({ color: 0x000000 });

  private damageFlashes: Map<string, number> = new Map();

  constructor(phaserScene: Phaser.Scene, hooks: Renderer3DHooks) {
    this.hooks = hooks;
    this.voxels = new VoxelFactory(phaserScene.textures);
    this.phaserCanvas = phaserScene.game.canvas;

    this.canvas3d = document.createElement('canvas');
    this.canvas3d.style.position = 'fixed';
    this.canvas3d.style.zIndex = '0';
    this.canvas3d.style.pointerEvents = 'none';
    this.phaserCanvas.style.position = 'relative';
    this.phaserCanvas.style.zIndex = '1';
    this.phaserCanvas.parentElement?.insertBefore(this.canvas3d, this.phaserCanvas);

    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas3d, antialias: !IS_MOBILE });
    this.renderer.setPixelRatio(IS_MOBILE ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(GAME_WIDTH, GAME_HEIGHT, false);
    this.renderer.shadowMap.enabled = !IS_MOBILE;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.setupLights();

    this.ringGeom.rotateX(-Math.PI / 2);
    this.discGeom.rotateX(-Math.PI / 2);

    this.aerialCam = new THREE.OrthographicCamera(
      -GRID_COLS / 2, GRID_COLS / 2, GRID_ROWS / 2, -GRID_ROWS / 2, 0.1, 100,
    );
    this.aerialCam.position.set(GRID_COLS / 2, 40, GRID_ROWS / 2);
    this.aerialCam.up.set(0, 0, -1);
    this.aerialCam.lookAt(GRID_COLS / 2, 0, GRID_ROWS / 2);
    this.aerialCam.updateProjectionMatrix();
    const shear = new THREE.Matrix4().set(
      1, 0, 0, 0,
      0, 1, SHEAR_K, SHEAR_K * 40,
      0, 0, 1, 0,
      0, 0, 0, 1,
    );
    this.aerialCam.projectionMatrix.multiply(shear);
    this.aerialCam.projectionMatrixInverse.copy(this.aerialCam.projectionMatrix).invert();

    this.freeCam = new THREE.PerspectiveCamera(60, MAP_WIDTH / MAP_HEIGHT, 0.05, 200);
    this.freeCam.rotation.order = 'YXZ';
    this.resetFreeCam();

    this.setupDomListeners();
    eventBus.on('enemy:damaged', (...args: unknown[]) => {
      const enemy = args[0] as EnemyInstance;
      if (enemy?.id) this.damageFlashes.set(enemy.id, 0.14);
    });

    this.syncLayout();
  }

  private setupLights(): void {
    const hemi = new THREE.HemisphereLight(0xcdddff, 0x554c3a, 0.95);
    this.scene.add(hemi);

    const dir = new THREE.DirectionalLight(0xfff2dd, 1.25);
    dir.position.set(GRID_COLS * 0.35, 26, GRID_ROWS * 0.15);
    dir.target.position.set(GRID_COLS / 2, 0, GRID_ROWS / 2);
    if (!IS_MOBILE) {
      dir.castShadow = true;
      dir.shadow.mapSize.set(2048, 2048);
      dir.shadow.camera.left = -GRID_COLS;
      dir.shadow.camera.right = GRID_COLS;
      dir.shadow.camera.top = GRID_ROWS;
      dir.shadow.camera.bottom = -GRID_ROWS;
      dir.shadow.camera.near = 1;
      dir.shadow.camera.far = 70;
      dir.shadow.bias = -0.0008;
    }
    this.scene.add(dir);
    this.scene.add(dir.target);
  }

  private setupDomListeners(): void {
    const sync = () => this.syncLayout();
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', () => {
      setTimeout(sync, 150);
      setTimeout(sync, 500);
    });
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(sync).observe(this.phaserCanvas);
    }

    window.addEventListener('keydown', (e) => {
      if (this.mode === 'free') this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    window.addEventListener('mousedown', (e) => {
      if (this.mode === 'free' && e.button === 2) {
        this.dragging = true;
        this.lastMouse = { x: e.clientX, y: e.clientY };
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 2) this.dragging = false;
    });
    window.addEventListener('mousemove', (e) => {
      if (this.mode !== 'free' || !this.dragging) return;
      const dx = e.clientX - this.lastMouse.x;
      const dy = e.clientY - this.lastMouse.y;
      this.lastMouse = { x: e.clientX, y: e.clientY };
      this.rotateFreeCamera(dx, dy);
    });
  }

  rotateFreeCamera(dx: number, dy: number): void {
    if (this.mode !== 'free') return;
    this.camYaw -= dx * 0.0045;
    this.camPitch = Math.max(-1.45, Math.min(1.45, this.camPitch - dy * 0.0045));
  }

  setFlightInput(key: string, active: boolean): void {
    if (active && this.mode === 'free') this.keys.add(key);
    else this.keys.delete(key);
  }

  private syncLayout(): void {
    const rect = this.phaserCanvas.getBoundingClientRect();
    this.canvas3d.style.left = `${rect.left}px`;
    this.canvas3d.style.top = `${rect.top}px`;
    this.canvas3d.style.width = `${rect.width}px`;
    this.canvas3d.style.height = `${rect.height}px`;
  }

  private resetFreeCam(): void {
    this.freeCam.position.set(GRID_COLS / 2, 6.5, GRID_ROWS + 7);
    this.camYaw = 0;
    this.camPitch = -0.5;
  }

  getMode(): CameraMode {
    return this.mode;
  }

  isFreeCamera(): boolean {
    return this.mode !== 'aerial';
  }

  isFpv(): boolean {
    return this.mode === 'fpv';
  }

  toggleCamera(): void {
    if (!this.hooks.canToggle()) return;
    this.switchMode(this.mode === 'aerial' ? 'free' : 'aerial');
  }

  enterFpv(target: FpvTarget): void {
    if (!this.hooks.canToggle()) return;
    this.fpvTarget = target;
    this.fpvLookPoint = null;
    this.switchMode('fpv');
  }

  exitToAerial(): void {
    this.switchMode('aerial');
  }

  private switchMode(mode: CameraMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    if (this.buildGuides) this.buildGuides.visible = mode === 'aerial';
    this.keys.clear();
    this.dragging = false;
    this.setPreview(null);
    if (mode !== 'fpv') {
      this.fpvTarget = null;
      this.restoreFpvHiddenMeshes();
    }
    if (mode === 'free') this.resetFreeCam();
    this.freeCam.fov = mode === 'fpv' ? 74 : 60;
    this.freeCam.updateProjectionMatrix();
    this.scene.fog = mode === 'aerial' ? null : new THREE.Fog(this.skyColor, 35, 110);
    this.hooks.onModeChanged(mode);
  }

  private restoreFpvHiddenMeshes(): void {
    for (const v of this.troopViews.values()) v.mesh.visible = true;
    for (const v of this.towerViews.values()) v.mesh.visible = true;
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.canvas3d.style.display = v ? 'block' : 'none';
  }

  /** Raycast pointer (game coords) against the ground plane. Returns tile-unit world point. */
  pickGround(pointerX: number, pointerY: number): { x: number; z: number } | null {
    if (this.mode === 'aerial') {
      const x = (pointerX - MAP_OFFSET_X) / TILE_SIZE;
      const z = (pointerY - MAP_OFFSET_Y) / TILE_SIZE;
      if (x < 0 || x >= GRID_COLS || z < 0 || z >= GRID_ROWS) return null;
      return { x, z };
    }
    const ndcX = ((pointerX - MAP_OFFSET_X) / MAP_WIDTH) * 2 - 1;
    const ndcY = -(((pointerY - MAP_OFFSET_Y) / MAP_HEIGHT) * 2 - 1);
    if (ndcX < -1 || ndcX > 1 || ndcY < -1 || ndcY > 1) return null;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.freeCam);
    const hit = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.groundPlane, hit)) return null;
    if (hit.x < 0 || hit.x >= GRID_COLS || hit.z < 0 || hit.z >= GRID_ROWS) return null;
    return { x: hit.x, z: hit.z };
  }

  pickTile(pointerX: number, pointerY: number): { x: number; y: number } | null {
    const pt = this.pickGround(pointerX, pointerY);
    if (!pt) return null;
    return { x: Math.floor(pt.x), y: Math.floor(pt.z) };
  }

  setPreview(info: PreviewInfo | null): void {
    this.previewInfo = info;
    if (!info) {
      if (this.previewMesh) this.previewMesh.visible = false;
      return;
    }
    if (info.texKey !== this.previewTexKey || !this.previewMesh) {
      const geom = this.voxels.getStandee(info.texKey);
      if (!geom) return;
      if (this.previewMesh) {
        this.scene.remove(this.previewMesh);
        this.previewMat?.dispose();
      }
      this.previewMat = new THREE.MeshLambertMaterial({
        vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false,
      });
      this.previewMesh = new THREE.Mesh(geom, this.previewMat);
      this.scene.add(this.previewMesh);
      this.previewTexKey = info.texKey;
    }
    this.previewMesh.visible = true;
    this.previewMesh.position.set(info.gridX + 0.5, 0.02, info.gridY + 0.5);
    this.previewMesh.scale.setScalar(info.scale ?? 1);
  }

  buildLevel(gridMap: GridMap): void {
    this.clearEntities();
    if (this.terrain) {
      this.scene.remove(this.terrain);
      this.terrain.traverse(object => {
        if (object instanceof THREE.InstancedMesh) object.dispose();
      });
    }
    for (const resource of this.terrainResources) resource.dispose();
    this.terrainResources.clear();

    const theme = gridMap.getTheme();
    this.skyColor = THEME_SKY[theme] ?? THEME_SKY.prairie;
    if (this.scene.fog) (this.scene.fog as THREE.Fog).color.setHex(this.skyColor);

    const terrain = new THREE.Group();
    const suffix = theme !== 'prairie' ? `-${theme}` : '';

    const planes = new Map<string, THREE.Vector3[]>();
    const walls = new Map<string, THREE.Vector3[]>();
    const decos = new Map<string, THREE.Vector3[]>();
    const guideVertices: number[] = [];

    const resolveKey = (base: string): string => {
      const themed = base + suffix;
      return this.voxels.hasTexture(themed) ? themed : base;
    };

    for (let y = 0; y < gridMap.rows; y++) {
      for (let x = 0; x < gridMap.cols; x++) {
        const tile = gridMap.getTile(x, y);
        const pos = new THREE.Vector3(x + 0.5, 0, y + 0.5);
        if (tile === TileType.BUILDABLE) {
          const left = x + 0.09, right = x + 0.91, top = y + 0.09, bottom = y + 0.91;
          const depth = 0.014;
          guideVertices.push(left, depth, top, left + 0.16, depth, top,
            left, depth, top, left, depth, top + 0.16,
            right, depth, bottom, right - 0.16, depth, bottom,
            right, depth, bottom, right, depth, bottom - 0.16);
        }
        if (tile === TileType.WALL) {
          const key = resolveKey('tile-wall');
          if (!walls.has(key)) walls.set(key, []);
          walls.get(key)!.push(pos);
        } else if (tile === TileType.DECORATION) {
          const key = resolveKey('tile-decoration');
          if (!decos.has(key)) decos.set(key, []);
          decos.get(key)!.push(pos);
        } else {
          const base = (tile === TileType.PATH || tile === TileType.SPAWN || tile === TileType.EXIT)
            ? 'tile-path' : 'tile-buildable';
          const key = resolveKey(base);
          if (!planes.has(key)) planes.set(key, []);
          planes.get(key)!.push(pos);
        }
      }
    }

    const planeGeom = new THREE.PlaneGeometry(1, 1);
    planeGeom.rotateX(-Math.PI / 2);
    const wallGeom = new THREE.BoxGeometry(1, 0.85, 1);
    const decoGeom = new THREE.BoxGeometry(0.5, 0.45, 0.5);
    const slabGeom = new THREE.BoxGeometry(gridMap.cols, 0.35, gridMap.rows);
    const slabMat = new THREE.MeshLambertMaterial({ color: new THREE.Color(this.skyColor).multiplyScalar(0.25) });
    const slab = new THREE.Mesh(slabGeom, slabMat);
    slab.position.set(gridMap.cols / 2, -0.185, gridMap.rows / 2);
    terrain.add(slab);
    for (const resource of [planeGeom, wallGeom, decoGeom, slabGeom, slabMat]) this.terrainResources.add(resource);
    const m = new THREE.Matrix4();
    const tileTint = new THREE.Color();
    const buildableTint = BUILDABLE_TINTS[theme] ?? BUILDABLE_TINTS.prairie;

    const addInstanced = (
      geom: THREE.BufferGeometry, positions: THREE.Vector3[], texKey: string, yOffset: number,
    ): void => {
      const tex = this.voxels.getTileTexture(texKey);
      const mat = new THREE.MeshLambertMaterial(tex ? { map: tex } : { color: 0x446644 });
      this.terrainResources.add(mat);
      const inst = new THREE.InstancedMesh(geom, mat, positions.length);
      const tint = texKey.startsWith('tile-buildable') ? buildableTint : [1, 1, 1] as const;
      positions.forEach((p, i) => {
        m.makeTranslation(p.x, p.y + yOffset, p.z);
        inst.setMatrixAt(i, m);
        const shade = 0.85 + ((Math.floor(p.x) * 7 + Math.floor(p.z) * 13) % 5) * 0.035;
        inst.setColorAt(i, tileTint.setRGB(tint[0] * shade, tint[1] * shade, tint[2] * shade));
      });
      inst.instanceMatrix.needsUpdate = true;
      inst.receiveShadow = true;
      terrain.add(inst);
    };

    for (const [key, positions] of planes) addInstanced(planeGeom, positions, key, 0);
    for (const [key, positions] of walls) addInstanced(wallGeom, positions, key, 0.425);
    for (const [key, positions] of decos) {
      addInstanced(planeGeom, positions, key, 0);
      addInstanced(decoGeom, positions, key, 0.225);
    }

    const guideGeometry = new THREE.BufferGeometry();
    guideGeometry.setAttribute('position', new THREE.Float32BufferAttribute(guideVertices, 3));
    const guideMaterial = new THREE.LineBasicMaterial({ color: 0xf3e7ad, transparent: true, opacity: 0.35, depthWrite: false });
    this.buildGuides = new THREE.LineSegments(guideGeometry, guideMaterial);
    this.buildGuides.visible = this.mode === 'aerial';
    terrain.add(this.buildGuides);
    this.terrainResources.add(guideGeometry);
    this.terrainResources.add(guideMaterial);

    const mark = (color: number, points: { x: number; y: number }[]) => {
      const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false });
      this.terrainResources.add(material);
      for (const point of points) {
        const ring = new THREE.Mesh(this.ringGeom, material);
        ring.position.set(point.x + 0.5, 0.024, point.y + 0.5);
        ring.scale.setScalar(0.41);
        terrain.add(ring);
      }
    };
    mark(0x9fd9e0, gridMap.getSpawnPoints());
    mark(0xf2cc81, [gridMap.getExitPoint()]);

    const gateGeom = this.voxels.getStandee('wall_gate');
    if (gateGeom) {
      const gateMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
      this.terrainResources.add(gateMaterial);
      const gate = new THREE.Mesh(gateGeom, gateMaterial);
      const exit = gridMap.getExitPoint();
      gate.position.set(exit.x + 0.5, 0, exit.y + 0.5);
      gate.scale.setScalar(1.35);
      gate.castShadow = !IS_MOBILE;
      terrain.add(gate);
    }

    this.terrain = terrain;
    this.scene.add(terrain);
  }

  clearEntities(): void {
    if (this.mode === 'fpv') this.exitToAerial();
    for (const v of this.enemyViews.values()) {
      this.scene.remove(v.mesh, v.hpGroup);
      v.mat.dispose();
      v.hpMat.dispose();
    }
    this.enemyViews.clear();
    for (const v of this.towerViews.values()) { this.scene.remove(v.mesh); v.mat.dispose(); }
    this.towerViews.clear();
    for (const v of this.troopViews.values()) { this.scene.remove(v.mesh); v.mat.dispose(); }
    this.troopViews.clear();
    for (const v of this.projViews.values()) this.scene.remove(v.mesh);
    this.projViews.clear();
    for (const mesh of this.troopProjViews.values()) this.scene.remove(mesh);
    this.troopProjViews.clear();
    for (const b of this.bursts) { b.meshes.forEach(mesh => this.scene.remove(mesh)); b.mat.dispose(); }
    this.bursts = [];
    this.damageFlashes.clear();
    this.setPreview(null);
  }

  private toWX(worldX: number): number { return (worldX - MAP_OFFSET_X) / TILE_SIZE; }
  private toWZ(worldY: number): number { return (worldY - MAP_OFFSET_Y) / TILE_SIZE; }

  frame(deltaMs: number, animDeltaMs: number, state: Scene3DState): void {
    if (!this.visible) return;
    const dt = deltaMs / 1000;
    const animDt = animDeltaMs / 1000;
    const time = performance.now() * 0.001;

    this.syncEnemies(state, animDt, dt, time);
    this.syncTowers(state.towers);
    this.syncTroops(state, dt);
    this.syncProjectiles(state.projectiles);
    this.syncTroopProjectiles(state.troopProjectiles, state.enemies);
    this.syncRanges(state.ranges);
    this.updateBursts(dt);

    if (this.mode === 'free') this.updateFreeCam(dt);
    if (this.mode === 'fpv') this.updateFpvCam(state, dt, time);

    this.render();
  }

  private syncEnemies(state: Scene3DState, animDt: number, dt: number, time: number): void {
    const alive = new Set<string>();
    const fpvId = this.fpvTarget?.kind === 'enemy' ? this.fpvTarget.id : null;

    for (const enemy of state.enemies) {
      if (enemy.currentHP <= 0) continue;
      alive.add(enemy.id);

      let view = this.enemyViews.get(enemy.id);
      if (!view) {
        view = this.createEnemyView(enemy);
        this.enemyViews.set(enemy.id, view);
      }

      view.frameTimer += animDt;
      const frameDur = 1 / WALK_FPS;
      if (view.frameTimer >= frameDur && view.frameCount > 1) {
        view.frameTimer %= frameDur;
        view.frame = (view.frame + 1) % view.frameCount;
        const g = this.voxels.getStandee(view.texKey, 32, view.frame);
        if (g) view.mesh.geometry = g;
      }

      const x = this.toWX(enemy.worldX);
      const z = this.toWZ(enemy.worldY);
      const dx = x - view.lastX;
      const dz = z - view.lastZ;
      if (Math.abs(dx) + Math.abs(dz) > 0.0001) {
        const target = Math.atan2(dx, dz);
        let diff = target - view.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        view.yaw += diff * Math.min(1, dt * 10);
      }
      view.lastX = x;
      view.lastZ = z;

      const hover = enemy.data.isAerial ? 0.55 + Math.sin(time * 3 + x * 2) * 0.07 : 0;
      view.mesh.position.set(x, hover, z);
      view.mesh.rotation.y = view.yaw;
      view.mesh.visible = enemy.id !== fpvId;

      const flash = this.damageFlashes.get(enemy.id) ?? 0;
      if (flash > 0) {
        this.damageFlashes.set(enemy.id, flash - dt);
        view.mat.emissive.setScalar(0.55);
      } else {
        view.mat.emissive.setScalar(0);
      }

      view.hpGroup.visible = this.mode !== 'aerial';
      if (view.hpGroup.visible) {
        const pct = Math.max(0.001, enemy.currentHP / enemy.data.hp);
        view.hpGroup.position.set(x, hover + 1.35, z);
        view.hpGroup.quaternion.copy(this.freeCam.quaternion);
        view.hpFill.scale.x = pct;
        view.hpFill.position.x = -(1 - pct) * 0.42;
        view.hpMat.color.setHex(pct > 0.5 ? 0x44cc44 : pct > 0.25 ? 0xffaa00 : 0xff2222);
      }
    }

    for (const [id, view] of this.enemyViews) {
      if (!alive.has(id)) {
        this.spawnBurst(view.mesh.position.x, 0.5, view.mesh.position.z, 0xff5544, 7);
        this.scene.remove(view.mesh, view.hpGroup);
        view.mat.dispose();
        view.hpMat.dispose();
        this.enemyViews.delete(id);
        this.damageFlashes.delete(id);
      }
    }
  }

  private createEnemyView(enemy: EnemyInstance): EnemyView {
    let texKey = enemy.data.id;
    let frameCount = ENEMY_FRAME_COUNTS[texKey] ?? 1;
    if (!this.voxels.hasTexture(texKey)) {
      texKey = 'character-placeholder';
      frameCount = 1;
    }
    const geom = this.voxels.getStandee(texKey, frameCount > 1 ? 32 : undefined, 0)
      ?? this.voxels.getStandee('character-placeholder')!;
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.castShadow = !IS_MOBILE;
    this.scene.add(mesh);

    const hpGroup = new THREE.Group();
    const bg = new THREE.Mesh(this.hpBgGeom, this.hpBgMat);
    const hpMat = new THREE.MeshBasicMaterial({ color: 0x44cc44 });
    const fill = new THREE.Mesh(this.hpFillGeom, hpMat);
    fill.position.z = 0.005;
    hpGroup.add(bg, fill);
    hpGroup.visible = false;
    this.scene.add(hpGroup);

    return {
      mesh, mat, frameCount, frameTimer: Math.random() * 0.15, frame: 0, texKey,
      lastX: this.toWX(enemy.worldX), lastZ: this.toWZ(enemy.worldY),
      yaw: Math.PI / 2, flash: 0, hpGroup, hpFill: fill, hpMat,
    };
  }

  private syncTowers(towers: TowerInstance[]): void {
    const alive = new Set<string>();
    const fpvKey = this.fpvTarget?.kind === 'tower'
      ? `${this.fpvTarget.gridX},${this.fpvTarget.gridY}` : null;

    for (const tower of towers) {
      const key = `${tower.gridX},${tower.gridY}`;
      alive.add(key);

      const lv = Math.min(tower.level, 7);
      let texKey = `${tower.data.id}_lv${lv}`;
      if (!this.voxels.hasTexture(texKey)) texKey = tower.data.id;

      let view = this.towerViews.get(key);
      if (view && view.texKey !== texKey) {
        this.scene.remove(view.mesh);
        view.mat.dispose();
        view = undefined;
        this.towerViews.delete(key);
      }
      if (!view) {
        const geom = this.voxels.getStandee(texKey);
        if (!geom) continue;
        const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
        const mesh = new THREE.Mesh(geom, mat);
        mesh.castShadow = !IS_MOBILE;
        mesh.position.set(this.toWX(tower.worldX), 0, this.toWZ(tower.worldY));
        this.scene.add(mesh);
        view = { mesh, mat, texKey, yaw: 0 };
        this.towerViews.set(key, view);
      }
      view.mesh.scale.setScalar(1 + Math.min(tower.level - 1, 6) * 0.06);
      view.mesh.visible = key !== fpvKey;
    }

    for (const [key, view] of this.towerViews) {
      if (!alive.has(key)) {
        this.scene.remove(view.mesh);
        view.mat.dispose();
        this.towerViews.delete(key);
      }
    }
  }

  private syncTroops(state: Scene3DState, dt: number): void {
    const alive = new Set<string>();
    const fpvId = this.fpvTarget?.kind === 'troop' ? this.fpvTarget.id : null;

    for (const troop of state.troops) {
      alive.add(troop.id);

      let view = this.troopViews.get(troop.id);
      if (!view) {
        let texKey = troop.character.data.id;
        if (!this.voxels.hasTexture(texKey)) texKey = `troop_${troop.character.data.type}`;
        const geom = this.voxels.getStandee(texKey);
        if (!geom) continue;
        const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
        const mesh = new THREE.Mesh(geom, mat);
        mesh.castShadow = !IS_MOBILE;
        mesh.scale.setScalar(troop.isOnTower ? 0.62 : 0.88);
        this.scene.add(mesh);
        view = { mesh, mat, texKey, yaw: Math.PI };
        this.troopViews.set(troop.id, view);
      }

      const x = this.toWX(troop.worldX);
      const z = this.toWZ(troop.worldY);
      const y = troop.isOnTower ? 0.92 : 0;
      view.mesh.position.set(x, y, z);
      view.mesh.visible = troop.id !== fpvId;

      let targetYaw = view.yaw;
      if (troop.targetEnemyId) {
        const enemy = state.enemies.find(e => e.id === troop.targetEnemyId);
        if (enemy) targetYaw = Math.atan2(this.toWX(enemy.worldX) - x, this.toWZ(enemy.worldY) - z);
      }
      let diff = targetYaw - view.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      view.yaw += diff * Math.min(1, dt * 8);
      view.mesh.rotation.y = view.yaw;
    }

    for (const [id, view] of this.troopViews) {
      if (!alive.has(id)) {
        this.scene.remove(view.mesh);
        view.mat.dispose();
        this.troopViews.delete(id);
      }
    }
  }

  private syncProjectiles(projectiles: Projectile[]): void {
    const alive = new Set<string>();

    for (const proj of projectiles) {
      alive.add(proj.id);
      let view = this.projViews.get(proj.id);
      if (!view) {
        const color = PROJ_COLORS[proj.towerId] ?? 0xffffff;
        const mesh = new THREE.Mesh(this.sphereGeom, new THREE.MeshBasicMaterial({ color }));
        mesh.scale.setScalar(0.09);
        this.scene.add(mesh);
        view = { mesh, color };
        this.projViews.set(proj.id, view);
      }
      view.mesh.position.set(this.toWX(proj.x), 0.62, this.toWZ(proj.y));
    }

    for (const [id, view] of this.projViews) {
      if (!alive.has(id)) {
        this.spawnBurst(view.mesh.position.x, view.mesh.position.y, view.mesh.position.z, view.color, 4);
        this.scene.remove(view.mesh);
        (view.mesh.material as THREE.Material).dispose();
        this.projViews.delete(id);
      }
    }
  }

  private syncTroopProjectiles(projs: TroopProjectile[], _enemies: EnemyInstance[]): void {
    const alive = new Set<string>();

    for (const proj of projs) {
      const key = `${proj.troopId}_${proj.targetId}`;
      alive.add(key);
      let mesh = this.troopProjViews.get(key);
      if (!mesh) {
        mesh = new THREE.Mesh(this.sphereGeom, new THREE.MeshBasicMaterial({ color: 0xffeeaa }));
        mesh.scale.setScalar(0.07);
        this.scene.add(mesh);
        this.troopProjViews.set(key, mesh);
      }
      mesh.position.set(this.toWX(proj.x), 0.58, this.toWZ(proj.y));
    }

    for (const [key, mesh] of this.troopProjViews) {
      if (!alive.has(key)) {
        this.scene.remove(mesh);
        (mesh.material as THREE.Material).dispose();
        this.troopProjViews.delete(key);
      }
    }
  }

  private syncRanges(ranges: RangeInfo[]): void {
    const items: { x: number; z: number; radius: number; color: number }[] =
      ranges.map(r => ({
        x: this.toWX(r.worldX), z: this.toWZ(r.worldY), radius: r.radiusTiles, color: r.color,
      }));

    if (this.previewInfo) {
      items.push({
        x: this.previewInfo.gridX + 0.5,
        z: this.previewInfo.gridY + 0.5,
        radius: this.previewInfo.radiusTiles,
        color: this.previewInfo.color,
      });
    }

    while (this.rangePool.length < items.length) {
      const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false });
      const discMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.08, depthWrite: false });
      const group = new THREE.Group();
      group.add(new THREE.Mesh(this.ringGeom, ringMat), new THREE.Mesh(this.discGeom, discMat));
      this.scene.add(group);
      this.rangePool.push({ group, ringMat, discMat });
    }

    for (let i = 0; i < this.rangePool.length; i++) {
      const view = this.rangePool[i];
      const item = items[i];
      if (!item) {
        view.group.visible = false;
        continue;
      }
      view.group.visible = true;
      view.group.position.set(item.x, 0.03, item.z);
      view.group.scale.setScalar(Math.max(0.001, item.radius));
      view.ringMat.color.setHex(item.color);
      view.discMat.color.setHex(item.color);
    }
  }

  private spawnBurst(x: number, y: number, z: number, color: number, count: number): void {
    if (this.bursts.length > 24) {
      const old = this.bursts.shift()!;
      old.meshes.forEach(mesh => this.scene.remove(mesh));
      old.mat.dispose();
    }
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true });
    const meshes: THREE.Mesh[] = [];
    const vels: THREE.Vector3[] = [];
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.cubeGeom, mat);
      mesh.position.set(x, y, z);
      this.scene.add(mesh);
      meshes.push(mesh);
      const a = Math.random() * Math.PI * 2;
      vels.push(new THREE.Vector3(Math.cos(a) * (1 + Math.random() * 2), 2 + Math.random() * 2.5, Math.sin(a) * (1 + Math.random() * 2)));
    }
    this.bursts.push({ meshes, vels, mat, life: 0.45, maxLife: 0.45 });
  }

  private updateBursts(dt: number): void {
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.life -= dt;
      if (b.life <= 0) {
        b.meshes.forEach(mesh => this.scene.remove(mesh));
        b.mat.dispose();
        this.bursts.splice(i, 1);
        continue;
      }
      b.mat.opacity = b.life / b.maxLife;
      for (let j = 0; j < b.meshes.length; j++) {
        const mesh = b.meshes[j];
        const v = b.vels[j];
        v.y -= 9 * dt;
        mesh.position.addScaledVector(v, dt);
        mesh.rotation.x += dt * 6;
        mesh.rotation.y += dt * 5;
      }
    }
  }

  private updateFreeCam(dt: number): void {
    const cam = this.freeCam;
    cam.rotation.set(this.camPitch, this.camYaw, 0);

    const speed = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) ? 16 : 6.5;
    const forward = new THREE.Vector3();
    cam.getWorldDirection(forward);
    const right = new THREE.Vector3().crossVectors(forward, cam.up).normalize();

    const move = new THREE.Vector3();
    if (this.keys.has('KeyW')) move.add(forward);
    if (this.keys.has('KeyS')) move.sub(forward);
    if (this.keys.has('KeyD')) move.add(right);
    if (this.keys.has('KeyA')) move.sub(right);
    if (this.keys.has('KeyE') || this.keys.has('Space')) move.y += 1;
    if (this.keys.has('KeyQ')) move.y -= 1;

    if (move.lengthSq() > 0) {
      move.normalize();
      cam.position.addScaledVector(move, speed * dt);
    }
    cam.position.x = Math.max(-12, Math.min(GRID_COLS + 12, cam.position.x));
    cam.position.y = Math.max(0.25, Math.min(35, cam.position.y));
    cam.position.z = Math.max(-12, Math.min(GRID_ROWS + 14, cam.position.z));
  }

  private updateFpvCam(state: Scene3DState, dt: number, time: number): void {
    if (!this.fpvTarget) {
      this.exitToAerial();
      return;
    }

    const target = this.fpvTarget;
    const eye = new THREE.Vector3();
    let lookPoint: THREE.Vector3 | null = null;

    if (target.kind === 'enemy') {
      const enemy = state.enemies.find(e => e.id === target.id && e.currentHP > 0);
      if (!enemy) {
        this.exitToAerial();
        return;
      }
      const x = this.toWX(enemy.worldX);
      const z = this.toWZ(enemy.worldY);
      const hover = enemy.data.isAerial ? 0.95 : 0.45;
      eye.set(x, hover, z);

      const next = enemy.path[Math.min(enemy.pathIndex, enemy.path.length - 1)];
      if (next) {
        lookPoint = new THREE.Vector3(next.x + 0.5, hover, next.y + 0.5);
      } else {
        const exit = state.enemies.find(e => e.id !== enemy.id && e.currentHP > 0);
        lookPoint = exit
          ? new THREE.Vector3(this.toWX(exit.worldX), hover, this.toWZ(exit.worldY))
          : new THREE.Vector3(x + 4, hover, z);
      }
    } else if (target.kind === 'troop') {
      const troop = state.troops.find(t => t.id === target.id);
      if (!troop) {
        this.exitToAerial();
        return;
      }
      const x = this.toWX(troop.worldX);
      const z = this.toWZ(troop.worldY);
      const baseY = troop.isOnTower ? 0.92 : 0;
      eye.set(x, baseY + 0.66, z);

      if (troop.targetEnemyId) {
        const enemy = state.enemies.find(e => e.id === troop.targetEnemyId);
        if (enemy) {
          const hover = enemy.data.isAerial ? 0.8 : 0.45;
          lookPoint = new THREE.Vector3(this.toWX(enemy.worldX), hover, this.toWZ(enemy.worldY));
        }
      }
      if (!lookPoint) {
        const dx = x - this.toWX(troop.homeWorldX);
        const dz = z - this.toWZ(troop.homeWorldY);
        if (Math.abs(dx) + Math.abs(dz) > 0.05) {
          lookPoint = new THREE.Vector3(x + dx * 4, eye.y, z + dz * 4);
        }
      }
    } else {
      const tower = state.towers.find(t => t.gridX === target.gridX && t.gridY === target.gridY);
      if (!tower) {
        this.exitToAerial();
        return;
      }
      const x = this.toWX(tower.worldX);
      const z = this.toWZ(tower.worldY);
      const scale = 1 + Math.min(tower.level - 1, 6) * 0.06;
      eye.set(x, 1.04 * scale + 0.12, z);

      let closest: EnemyInstance | null = null;
      let closestDist = tower.data.range;
      for (const enemy of state.enemies) {
        if (enemy.currentHP <= 0) continue;
        const dx = this.toWX(enemy.worldX) - x;
        const dz = this.toWZ(enemy.worldY) - z;
        const dist = Math.sqrt(dx * dx + dz * dz);
        if (dist <= closestDist) {
          closestDist = dist;
          closest = enemy;
        }
      }
      if (closest) {
        const hover = closest.data.isAerial ? 0.8 : 0.4;
        lookPoint = new THREE.Vector3(this.toWX(closest.worldX), hover, this.toWZ(closest.worldY));
      } else {
        this.fpvIdleYaw += dt * 0.35;
        lookPoint = new THREE.Vector3(
          x + Math.sin(this.fpvIdleYaw) * 5,
          eye.y - 0.5 + Math.sin(time * 0.5) * 0.2,
          z + Math.cos(this.fpvIdleYaw) * 5,
        );
      }
    }

    this.freeCam.position.lerp(eye, Math.min(1, dt * 12));

    if (lookPoint) this.fpvLookPoint = lookPoint;
    if (this.fpvLookPoint) {
      const lookMatrix = new THREE.Matrix4().lookAt(this.freeCam.position, this.fpvLookPoint, new THREE.Vector3(0, 1, 0));
      const desired = new THREE.Quaternion().setFromRotationMatrix(lookMatrix);
      this.freeCam.quaternion.slerp(desired, Math.min(1, dt * 6));
    }
  }

  private render(): void {
    const r = this.renderer;
    const glY = GAME_HEIGHT - MAP_OFFSET_Y - MAP_HEIGHT;

    r.setScissorTest(false);
    r.setViewport(0, 0, GAME_WIDTH, GAME_HEIGHT);
    r.setClearColor(0x1a1a2e, 1);
    r.clear();

    r.setViewport(MAP_OFFSET_X, glY, MAP_WIDTH, MAP_HEIGHT);
    r.setScissor(MAP_OFFSET_X, glY, MAP_WIDTH, MAP_HEIGHT);
    r.setScissorTest(true);
    r.setClearColor(this.mode === 'aerial' ? AERIAL_BG : this.skyColor, 1);
    r.clear();
    r.render(this.scene, this.mode === 'aerial' ? this.aerialCam : this.freeCam);
  }
}
