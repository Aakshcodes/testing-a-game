import * as THREE from 'three';
import { ResourceManager } from '../optimization/ResourceManager';

export interface RoadTextureSet {
  colorMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  shoulderMap: THREE.CanvasTexture;
  shoulderNormalMap: THREE.CanvasTexture;
}

export interface TerrainDetailSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

function createHash(seed: number): (x: number, y: number) => number {
  return (x: number, y: number) => {
    const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
    return n - Math.floor(n);
  };
}

function createTileNoise(seed: number): (x: number, y: number, period: number) => number {
  const hash = createHash(seed);
  return (x: number, y: number, period: number) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const x0 = ((ix % period) + period) % period;
    const y0 = ((iy % period) + period) % period;
    const x1 = (x0 + 1) % period;
    const y1 = (y0 + 1) % period;
    const a = hash(x0, y0);
    const b = hash(x1, y0);
    const c = hash(x0, y1);
    const d = hash(x1, y1);
    return (a + (b - a) * ux) + ((c - a) + (a - b - c + d) * ux) * uy;
  };
}

function tileCellularPebbles(
  u: number,
  v: number,
  cells: number,
  hash: (x: number, y: number) => number,
): { edgeHeight: number; tint: number } {
  const gx = u * cells;
  const gy = v * cells;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  let d1 = 9.0;
  let d2 = 9.0;
  let bestCell = 0.5;

  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const cx = ix + ox;
      const cy = iy + oy;
      const wx = ((cx % cells) + cells) % cells;
      const wy = ((cy % cells) + cells) % cells;
      const px = cx + 0.16 + hash(wx, wy) * 0.68;
      const py = cy + 0.16 + hash(wx + 19, wy + 37) * 0.68;
      const dx = px - gx;
      const dy = py - gy;
      const dist = Math.hypot(dx, dy);
      if (dist < d1) {
        d2 = d1;
        d1 = dist;
        bestCell = hash(wx + 71, wy + 13);
      } else if (dist < d2) {
        d2 = dist;
      }
    }
  }

  const ridge = Math.max(0, Math.min(1, (d2 - d1) * 2.1));
  return { edgeHeight: Math.sqrt(ridge), tint: bestCell };
}

function buildNormalFromHeight(
  heightData: Float32Array,
  size: number,
  strength: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;

  const sample = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heightData[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = sample(x - 1, y);
      const hR = sample(x + 1, y);
      const hD = sample(x, y - 1);
      const hU = sample(x, y + 1);
      const dx = (hL - hR) * strength;
      const dy = (hD - hU) * strength;
      const len = Math.hypot(dx, dy, 1);
      const idx = (y * size + x) * 4;
      d[idx] = Math.round(((dx / len) * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round(((dy / len) * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export class ProceduralTextures {
  private static roadCache = new Map<string, RoadTextureSet>();
  private static terrainCache = new Map<string, TerrainDetailSet>();

  private static createRoadAuxiliaryMaps(
    maxAnisotropy: number,
    size: number,
    rand: (x: number, y: number) => number,
    heightField: Float32Array,
    normalStrength = 3.1,
  ): {
    normalMap: THREE.CanvasTexture;
    roughnessMap: THREE.CanvasTexture;
    shoulderMap: THREE.CanvasTexture;
    shoulderNormalMap: THREE.CanvasTexture;
  } {
    const roughCanvas = document.createElement('canvas');
    roughCanvas.width = size;
    roughCanvas.height = size;
    const rCtx = roughCanvas.getContext('2d')!;
    const rImg = rCtx.createImageData(size, size);
    const rd = rImg.data;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const grain = heightField[y * size + x];
        const trackA = Math.exp(-Math.pow((u - 0.27) * 10, 2));
        const trackB = Math.exp(-Math.pow((u - 0.73) * 10, 2));
        const wear = Math.max(trackA, trackB);
        const val = Math.max(0, Math.min(255, Math.round((0.91 - wear * 0.34 + (grain - 0.5) * 0.2) * 255)));
        const idx = (y * size + x) * 4;
        rd[idx] = val;
        rd[idx + 1] = val;
        rd[idx + 2] = val;
        rd[idx + 3] = 255;
      }
    }
    rCtx.putImageData(rImg, 0, 0);
    const roughnessMap = new THREE.CanvasTexture(roughCanvas);
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.anisotropy = maxAnisotropy;

    const normalMap = buildNormalFromHeight(heightField, size, normalStrength);
    normalMap.anisotropy = maxAnisotropy;

    const shSize = Math.max(256, Math.floor(size * 0.5));
    const shNoise = createTileNoise(91);
    const shHeight = new Float32Array(shSize * shSize);
    const shCanvas = document.createElement('canvas');
    shCanvas.width = shSize;
    shCanvas.height = shSize;
    const sCtx = shCanvas.getContext('2d')!;
    const sImg = sCtx.createImageData(shSize, shSize);
    const sd = sImg.data;
    for (let y = 0; y < shSize; y++) {
      for (let x = 0; x < shSize; x++) {
        const u = x / shSize;
        const v = y / shSize;
        const n1 = shNoise(u * 10, v * 14, 14);
        const n2 = shNoise(u * 28, v * 36, 36);
        const pebble = tileCellularPebbles(u, v, 18, rand);
        const fine = rand(x, y);
        const g =
          n1 * 0.24 + n2 * 0.26 + pebble.edgeHeight * 0.34 + fine * 0.16;
        shHeight[y * shSize + x] = g;
        const mineral = (pebble.tint - 0.5) * 26;
        const speckle = fine > 0.9 ? 18 : 0;
        const idx = (y * shSize + x) * 4;
        sd[idx] = Math.max(28, Math.min(255, Math.round(74 + g * 58 + mineral + speckle)));
        sd[idx + 1] = Math.max(26, Math.min(255, Math.round(70 + g * 52 + mineral * 0.8 + speckle)));
        sd[idx + 2] = Math.max(24, Math.min(255, Math.round(62 + g * 45 + mineral * 0.5 + speckle)));
        sd[idx + 3] = 255;
      }
    }
    sCtx.putImageData(sImg, 0, 0);
    const shoulderMap = new THREE.CanvasTexture(shCanvas);
    shoulderMap.wrapS = THREE.RepeatWrapping;
    shoulderMap.wrapT = THREE.RepeatWrapping;
    shoulderMap.colorSpace = THREE.SRGBColorSpace;
    shoulderMap.anisotropy = maxAnisotropy;

    const shoulderNormalMap = buildNormalFromHeight(shHeight, shSize, 3.2);
    shoulderNormalMap.anisotropy = maxAnisotropy;

    return { normalMap, roughnessMap, shoulderMap, shoulderNormalMap };
  }

  static createRoadTextures(
    _resources: ResourceManager,
    maxAnisotropy: number,
    size = 768,
  ): RoadTextureSet {
    const key = `tarmac:${size}:${maxAnisotropy}`;
    const cached = this.roadCache.get(key);
    if (cached) return cached;

    const rand = createHash(42);
    const noise = createTileNoise(42);
    const heightField = new Float32Array(size * size);
    const scale = size / 512;

    const colorCanvas = document.createElement('canvas');
    colorCanvas.width = size;
    colorCanvas.height = size;
    const cCtx = colorCanvas.getContext('2d')!;
    const img = cCtx.createImageData(size, size);
    const px = img.data;

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const v = y / size;
        const fine = rand(x, y);
        const med = noise(u * 48, v * 48, 48);
        const patch = noise(u * 10, v * 10, 10);
        const pebble = fine > 0.93 ? 0.18 : 0;
        const grain = fine * 0.42 + med * 0.36 + patch * 0.22 + pebble;
        heightField[y * size + x] = grain;

        const trackA = Math.exp(-Math.pow((u - 0.27) * 10, 2));
        const trackB = Math.exp(-Math.pow((u - 0.73) * 10, 2));
        const wear = Math.max(trackA, trackB);
        const crackNoise = Math.abs(noise(u * 14, v * 28, 28) - 0.5);
        const hairline = crackNoise < 0.012 ? 0.25 : 0;
        const seamMask = Math.exp(-Math.pow((u - 0.5) * 44, 2)) * (0.4 + 0.6 * Math.sin(v * Math.PI * 6));

        const base = 36 + (grain - 0.5) * 30 - wear * 10 - seamMask * 5 - hairline * 14;
        const warmTint = patch * 4;
        const idx = (y * size + x) * 4;
        px[idx] = Math.max(10, Math.min(255, base + warmTint));
        px[idx + 1] = Math.max(10, Math.min(255, base + 1 + warmTint * 0.6));
        px[idx + 2] = Math.max(12, Math.min(255, base + 4));
        px[idx + 3] = 255;
      }
    }
    cCtx.putImageData(img, 0, 0);

    const edgeOffset = Math.round(14 * scale);
    const edgeWidth = Math.round(10 * scale);
    const step = Math.max(4, Math.round(8 * scale));
    for (let y = 0; y < size; y += step) {
      const fade = 0.74 + rand(1, y) * 0.24;
      cCtx.fillStyle = `rgba(232, 234, 230, ${fade.toFixed(2)})`;
      cCtx.fillRect(edgeOffset, y, edgeWidth, step);
      cCtx.fillRect(size - edgeOffset - edgeWidth, y, edgeWidth, step);
    }

    const dashStep = Math.round(128 * scale);
    const dashLen = Math.round(74 * scale);
    const dashW = Math.round(10 * scale);
    for (let y = Math.round(24 * scale); y < size; y += dashStep) {
      cCtx.fillStyle = 'rgba(242, 184, 36, 0.94)';
      cCtx.fillRect(size * 0.5 - dashW * 0.5, y, dashW, dashLen);
      cCtx.fillStyle = 'rgba(34, 37, 42, 0.28)';
      const stipples = Math.round(22 * scale);
      for (let s = 0; s < stipples; s++) {
        cCtx.fillRect(
          size * 0.5 - dashW * 0.5 + rand(s, y) * (dashW - 1),
          y + rand(y, s) * (dashLen - 2),
          Math.max(1, Math.round(2 * scale)),
          Math.max(1, Math.round(2 * scale)),
        );
      }
    }

    const colorMap = new THREE.CanvasTexture(colorCanvas);
    colorMap.wrapS = THREE.RepeatWrapping;
    colorMap.wrapT = THREE.RepeatWrapping;
    colorMap.colorSpace = THREE.SRGBColorSpace;
    colorMap.anisotropy = maxAnisotropy;

    const aux = ProceduralTextures.createRoadAuxiliaryMaps(maxAnisotropy, size, rand, heightField, 3.2);
    const set: RoadTextureSet = { colorMap, ...aux };
    this.roadCache.set(key, set);
    return set;
  }

  static createTerrainDetailTextures(
    _resources: ResourceManager,
    maxAnisotropy: number,
    size = 512,
  ): TerrainDetailSet {
    const key = `terrain:${size}:${maxAnisotropy}`;
    const cached = this.terrainCache.get(key);
    if (cached) return cached;

    const rand = createHash(108);
    const noise = createTileNoise(108);
    const heightField = new Float32Array(size * size);

    const cCanvas = document.createElement('canvas');
    cCanvas.width = size;
    cCanvas.height = size;
    const cCtx = cCanvas.getContext('2d')!;
    const cImg = cCtx.createImageData(size, size);
    const cd = cImg.data;

    const rCanvas = document.createElement('canvas');
    rCanvas.width = size;
    rCanvas.height = size;
    const rCtx = rCanvas.getContext('2d')!;
    const rImg = rCtx.createImageData(size, size);
    const rd = rImg.data;

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const v = y / size;
        const macro = noise(u * 8, v * 8, 8);
        const tuft = noise(u * 24, v * 24, 24);
        const blades = noise(u * 56, v * 28, 56);
        const coarsePebble = tileCellularPebbles(u, v, 14, rand);
        const finePebble = tileCellularPebbles(u + 0.31, v + 0.17, 30, rand);
        const grit = rand(x, y);

        const pebbleH = coarsePebble.edgeHeight * 0.62 + finePebble.edgeHeight * 0.38;
        const organicH = macro * 0.26 + tuft * 0.32 + blades * 0.24 + grit * 0.18;
        const h = organicH * 0.56 + pebbleH * 0.44;
        heightField[y * size + x] = h;

        const creviceAO = 0.78 + Math.min(1, pebbleH * 1.15) * 0.22;
        const stoneTint = (coarsePebble.tint - 0.5) * 24;
        const shade = Math.max(0, Math.min(255, Math.round((204 + (h - 0.48) * 108) * creviceAO)));
        const rough = Math.max(
          0,
          Math.min(255, Math.round((0.88 - pebbleH * 0.18 + (0.5 - organicH) * 0.18) * 255)),
        );
        const idx = (y * size + x) * 4;
        cd[idx] = Math.max(0, Math.min(255, Math.round(shade + stoneTint * 0.45)));
        cd[idx + 1] = Math.max(0, Math.min(255, Math.round(shade + 4 + stoneTint * 0.3)));
        cd[idx + 2] = Math.max(0, Math.min(255, Math.round(shade - 5 - stoneTint * 0.2)));
        cd[idx + 3] = 255;

        rd[idx] = rough;
        rd[idx + 1] = rough;
        rd[idx + 2] = rough;
        rd[idx + 3] = 255;
      }
    }
    cCtx.putImageData(cImg, 0, 0);
    rCtx.putImageData(rImg, 0, 0);

    const repeatCount = 128;
    const map = new THREE.CanvasTexture(cCanvas);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(repeatCount, repeatCount);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = maxAnisotropy;

    const roughnessMap = new THREE.CanvasTexture(rCanvas);
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.repeat.set(repeatCount, repeatCount);
    roughnessMap.anisotropy = maxAnisotropy;

    const normalMap = buildNormalFromHeight(heightField, size, 3.85);
    normalMap.repeat.set(repeatCount, repeatCount);
    normalMap.anisotropy = maxAnisotropy;

    const set: TerrainDetailSet = { map, normalMap, roughnessMap };
    this.terrainCache.set(key, set);
    return set;
  }

  static createAvenueTextures(
    _resources: ResourceManager,
    maxAnisotropy: number,
    size = 768,
  ): RoadTextureSet {
    const key = `avenue:${size}:${maxAnisotropy}`;
    const cached = this.roadCache.get(key);
    if (cached) return cached;

    const rand = createHash(77);
    const noise = createTileNoise(77);
    const heightField = new Float32Array(size * size);
    const scale = size / 512;

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    const px = img.data;

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const v = y / size;
        const n1 = noise(u * 40, v * 40, 40);
        const n2 = noise(u * 12, v * 12, 12);
        const fine = rand(x, y);
        const grain = n1 * 0.35 + n2 * 0.25 + fine * 0.4;
        heightField[y * size + x] = grain;

        const trackA = Math.exp(-Math.pow((u - 0.27) * 10, 2));
        const trackB = Math.exp(-Math.pow((u - 0.73) * 10, 2));
        const wear = Math.max(trackA, trackB);
        const base = 31 + (grain - 0.5) * 24 - wear * 8;
        const idx = (y * size + x) * 4;
        px[idx] = Math.max(12, Math.min(255, base));
        px[idx + 1] = Math.max(12, Math.min(255, base + 2));
        px[idx + 2] = Math.max(14, Math.min(255, base + 5));
        px[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    const edgeOff = Math.round(14 * scale);
    const edgeW = Math.round(8 * scale);
    ctx.fillStyle = '#e8ecf2';
    ctx.fillRect(edgeOff, 0, edgeW, size);
    ctx.fillRect(size - edgeOff - edgeW, 0, edgeW, size);
    ctx.fillStyle = '#f2b705';
    const cW = Math.round(6 * scale);
    ctx.fillRect(size * 0.5 - Math.round(10 * scale), 0, cW, size);
    ctx.fillRect(size * 0.5 + Math.round(4 * scale), 0, cW, size);

    const colorMap = new THREE.CanvasTexture(canvas);
    colorMap.wrapS = THREE.RepeatWrapping;
    colorMap.wrapT = THREE.RepeatWrapping;
    colorMap.colorSpace = THREE.SRGBColorSpace;
    colorMap.anisotropy = maxAnisotropy;

    const aux = ProceduralTextures.createRoadAuxiliaryMaps(maxAnisotropy, size, rand, heightField, 2.7);
    const set: RoadTextureSet = { colorMap, ...aux };
    this.roadCache.set(key, set);
    return set;
  }

  static createCobbleTextures(
    _resources: ResourceManager,
    maxAnisotropy: number,
    size = 768,
  ): RoadTextureSet {
    const key = `cobble:${size}:${maxAnisotropy}`;
    const cached = this.roadCache.get(key);
    if (cached) return cached;

    const rand = createHash(202);
    const heightField = new Float32Array(size * size);
    const scale = size / 512;

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#3c352c';
    ctx.fillRect(0, 0, size, size);

    const cols = 12;
    const rows = 16;
    const cw = size / cols;
    const rh = size / rows;
    const gap = 2.5 * scale;

    for (let r = 0; r < rows; r++) {
      const xShift = (r % 2) * (cw * 0.5);
      for (let c = -1; c <= cols; c++) {
        const bx = c * cw + xShift;
        const by = r * rh;
        const tone = 82 + Math.floor(rand(c + r * 31, r) * 46);
        const warm = Math.floor(rand(r, c * 17) * 16);
        ctx.fillStyle = `rgb(${tone + warm},${tone + 2},${tone - 6})`;
        ctx.fillRect(bx + gap, by + gap, cw - gap * 2, rh - gap * 2);

        ctx.fillStyle = 'rgba(255, 245, 230, 0.09)';
        ctx.fillRect(bx + gap, by + gap, cw - gap * 2, Math.max(2, 3 * scale));

        const x0 = Math.max(0, Math.floor(bx + gap));
        const x1 = Math.min(size - 1, Math.floor(bx + cw - gap));
        const y0 = Math.max(0, Math.floor(by + gap));
        const y1 = Math.min(size - 1, Math.floor(by + rh - gap));
        const hVal = 0.68 + rand(c, r) * 0.32;
        for (let py = y0; py <= y1; py++) {
          for (let px = x0; px <= x1; px++) {
            const edgeDist = Math.min(px - x0, x1 - px, py - y0, y1 - py);
            const bevel = Math.min(1, edgeDist / Math.max(2, 4 * scale));
            heightField[py * size + px] = hVal * (0.55 + 0.45 * bevel) + rand(px, py) * 0.08;
          }
        }
      }
    }

    const colorMap = new THREE.CanvasTexture(canvas);
    colorMap.wrapS = THREE.RepeatWrapping;
    colorMap.wrapT = THREE.RepeatWrapping;
    colorMap.colorSpace = THREE.SRGBColorSpace;
    colorMap.anisotropy = maxAnisotropy;

    const aux = ProceduralTextures.createRoadAuxiliaryMaps(maxAnisotropy, size, rand, heightField, 3.5);
    const set: RoadTextureSet = { colorMap, ...aux };
    this.roadCache.set(key, set);
    return set;
  }

  static createContactShadowTexture(resources: ResourceManager): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.12, size / 2, size / 2, size * 0.48);
    grad.addColorStop(0, 'rgba(6, 10, 18, 0.72)');
    grad.addColorStop(0.55, 'rgba(6, 10, 18, 0.42)');
    grad.addColorStop(1, 'rgba(6, 10, 18, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const tex = resources.trackTexture(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
}
