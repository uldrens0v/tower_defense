import * as THREE from 'three';

const ALPHA_THRESHOLD = 40;
const MAX_HALF_DEPTH = 2.5;

const FACE_SHADE = {
  top: 1.0,
  bottom: 0.55,
  left: 0.74,
  right: 0.74,
  front: 0.94,
  back: 0.68,
};

interface PixelGrid {
  w: number;
  h: number;
  solid: Uint8Array;
  halfDepth: Float32Array;
  r: Float32Array;
  g: Float32Array;
  b: Float32Array;
}

export class VoxelFactory {
  private textures: Phaser.Textures.TextureManager;
  private geomCache: Map<string, THREE.BufferGeometry | null> = new Map();
  private tileTexCache: Map<string, THREE.CanvasTexture | null> = new Map();

  constructor(textures: Phaser.Textures.TextureManager) {
    this.textures = textures;
  }

  hasTexture(key: string): boolean {
    return this.textures.exists(key);
  }

  getStandee(key: string, frameWidth?: number, frameIndex = 0): THREE.BufferGeometry | null {
    const cacheKey = `${key}#${frameWidth ?? 0}#${frameIndex}`;
    if (this.geomCache.has(cacheKey)) return this.geomCache.get(cacheKey)!;
    const geom = this.buildStandee(key, frameWidth, frameIndex);
    this.geomCache.set(cacheKey, geom);
    return geom;
  }

  getTileTexture(key: string): THREE.CanvasTexture | null {
    if (this.tileTexCache.has(key)) return this.tileTexCache.get(key)!;
    const img = this.getSourceImage(key);
    let tex: THREE.CanvasTexture | null = null;
    if (img) {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      canvas.getContext('2d')!.drawImage(img, 0, 0);
      tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
    }
    this.tileTexCache.set(key, tex);
    return tex;
  }

  private getSourceImage(key: string): HTMLImageElement | HTMLCanvasElement | null {
    if (!this.textures.exists(key)) return null;
    const src = this.textures.get(key).getSourceImage();
    if (src instanceof HTMLImageElement || src instanceof HTMLCanvasElement) return src;
    return null;
  }

  private readPixels(key: string, frameWidth?: number, frameIndex = 0): PixelGrid | null {
    const img = this.getSourceImage(key);
    if (!img) return null;

    const fw = frameWidth ?? img.width;
    const fh = img.height;
    const sx = frameIndex * fw;
    if (sx + fw > img.width) return null;

    const canvas = document.createElement('canvas');
    canvas.width = fw;
    canvas.height = fh;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, sx, 0, fw, fh, 0, 0, fw, fh);
    const data = ctx.getImageData(0, 0, fw, fh).data;

    const n = fw * fh;
    const grid: PixelGrid = {
      w: fw, h: fh,
      solid: new Uint8Array(n),
      halfDepth: new Float32Array(n),
      r: new Float32Array(n),
      g: new Float32Array(n),
      b: new Float32Array(n),
    };

    const col = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const a = data[i * 4 + 3];
      if (a < ALPHA_THRESHOLD) continue;
      grid.solid[i] = 1;
      col.setRGB(data[i * 4] / 255, data[i * 4 + 1] / 255, data[i * 4 + 2] / 255).convertSRGBToLinear();
      grid.r[i] = col.r;
      grid.g[i] = col.g;
      grid.b[i] = col.b;
    }

    this.computeHalfDepth(grid);
    return grid;
  }

  private computeHalfDepth(grid: PixelGrid): void {
    const { w, h, solid } = grid;
    const dist = new Float32Array(w * h).fill(Infinity);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!solid[i]) { dist[i] = 0; continue; }
        let d = dist[i];
        if (x > 0) d = Math.min(d, dist[i - 1] + 1);
        if (y > 0) d = Math.min(d, dist[i - w] + 1);
        dist[i] = d;
      }
    }
    for (let y = h - 1; y >= 0; y--) {
      for (let x = w - 1; x >= 0; x--) {
        const i = y * w + x;
        if (!solid[i]) continue;
        let d = dist[i];
        if (x < w - 1) d = Math.min(d, dist[i + 1] + 1);
        if (y < h - 1) d = Math.min(d, dist[i + w] + 1);
        dist[i] = d;
      }
    }
    for (let i = 0; i < w * h; i++) {
      if (solid[i]) grid.halfDepth[i] = Math.min(MAX_HALF_DEPTH, 0.5 + dist[i] * 0.7);
    }
  }

  private buildStandee(key: string, frameWidth?: number, frameIndex = 0): THREE.BufferGeometry | null {
    const grid = this.readPixels(key, frameWidth, frameIndex);
    if (!grid) return null;

    const { w, h, solid, halfDepth } = grid;
    const s = 1 / 32;

    const positions: number[] = [];
    const normals: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];

    const quad = (
      v0: number[], v1: number[], v2: number[], v3: number[],
      normal: number[], r: number, g: number, b: number, shade: number,
    ): void => {
      const base = positions.length / 3;
      positions.push(...v0, ...v1, ...v2, ...v3);
      for (let k = 0; k < 4; k++) {
        normals.push(...normal);
        colors.push(r * shade, g * shade, b * shade);
      }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };

    const isSolid = (x: number, y: number): boolean =>
      x >= 0 && x < w && y >= 0 && y < h && solid[y * w + x] === 1;
    const hd = (x: number, y: number): number =>
      isSolid(x, y) ? halfDepth[y * w + x] : 0;

    for (let py = 0; py < h; py++) {
      for (let px = 0; px < w; px++) {
        const i = py * w + px;
        if (!solid[i]) continue;

        const r = grid.r[i], g = grid.g[i], b = grid.b[i];
        const d = halfDepth[i] * s;
        const x0 = (px - w / 2) * s;
        const x1 = x0 + s;
        const y1 = (h - py) * s;
        const y0 = y1 - s;

        quad([x0, y0, d], [x1, y0, d], [x1, y1, d], [x0, y1, d], [0, 0, 1], r, g, b, FACE_SHADE.front);
        quad([x1, y0, -d], [x0, y0, -d], [x0, y1, -d], [x1, y1, -d], [0, 0, -1], r, g, b, FACE_SHADE.back);

        if (hd(px - 1, py) < halfDepth[i]) {
          quad([x0, y0, -d], [x0, y0, d], [x0, y1, d], [x0, y1, -d], [-1, 0, 0], r, g, b, FACE_SHADE.left);
        }
        if (hd(px + 1, py) < halfDepth[i]) {
          quad([x1, y0, d], [x1, y0, -d], [x1, y1, -d], [x1, y1, d], [1, 0, 0], r, g, b, FACE_SHADE.right);
        }
        if (hd(px, py - 1) < halfDepth[i]) {
          quad([x0, y1, d], [x1, y1, d], [x1, y1, -d], [x0, y1, -d], [0, 1, 0], r, g, b, FACE_SHADE.top);
        }
        if (hd(px, py + 1) < halfDepth[i]) {
          quad([x0, y0, -d], [x1, y0, -d], [x1, y0, d], [x0, y0, d], [0, -1, 0], r, g, b, FACE_SHADE.bottom);
        }
      }
    }

    if (positions.length === 0) return null;

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geom.setIndex(indices);
    geom.computeBoundingSphere();
    return geom;
  }
}
