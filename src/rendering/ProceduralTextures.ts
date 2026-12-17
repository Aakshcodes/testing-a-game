import * as THREE from 'three';
import { ResourceManager } from '../optimization/ResourceManager';

export interface RoadTextureSet {
  colorMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  shoulderMap: THREE.CanvasTexture;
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

function buildNormalFromHeight(
  heightData: Float32Array,
  size: number,
  strength: number,
  resources: ResourceManager,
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
  return resources.trackTexture(tex);
}

export class ProceduralTextures {
  private static createRoadAuxiliaryMaps(
    resources: ResourceManager,
    maxAnisotropy: number,
    size: number,
    rand: (x: number, y: number) => number,
    heightField?: Float32Array,
  ): { normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture; shoulderMap: THREE.CanvasTexture } {
    const hf = heightField ?? (() => {
      const data = new Float32Array(size * size);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const fine = rand(x, y);
          const med = rand(Math.floor(x * 0.45), Math.floor(y * 0.45));
          data[y * size + x] = fine * 0.6 + med * 0.4;
        }
      }
      return data;
    })();

    const roughCanvas = document.createElement('canvas');
    roughCanvas.width = size;
    roughCanvas.height = size;
    const rCtx = roughCanvas.getContext('2d')!;
    const rImg = rCtx.createImageData(size, size);
    const rd = rImg.data;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const grain = hf[y * size + x];
        const trackA = Math.exp(-Math.pow((u - 0.27) * 10, 2));
        const trackB = Math.exp(-Math.pow((u - 0.73) * 10, 2));
        const wear = Math.max(trackA, trackB);
        const val = Math.max(0, Math.min(255, Math.round((0.9 - wear * 0.3 + (grain - 0.5) * 0.16) * 255)));
        const idx = (y * size + x) * 4;
        rd[idx] = val;
        rd[idx + 1] = val;
        rd[idx + 2] = val;
        rd[idx + 3] = 255;
      }
    }
    rCtx.putImageData(rImg, 0, 0);
    const roughnessMap = resources.trackTexture(new THREE.CanvasTexture(roughCanvas));
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.anisotropy = maxAnisotropy;

    const normalMap = buildNormalFromHeight(hf, size, 2.8, resources);
    normalMap.anisotropy = maxAnisotropy;

    const shSize = Math.max(256, Math.floor(size * 0.5));
    const shCanvas = document.createElement('canvas');
    shCanvas.width = shSize;
    shCanvas.height = shSize;
    const sCtx = shCanvas.getContext('2d')!;
    const sImg = sCtx.createImageData(shSize, shSize);
    const sd = sImg.data;
    for (let y = 0; y < shSize; y++) {
      for (let x = 0; x < shSize; x++) {
        const fine = rand(x * 1.3, y * 1.3);
        const clump = rand(Math.floor(x / 3), Math.floor(y / 3));
        const stone = fine > 0.92 ? 0.22 : 0;
        const g = fine * 0.62 + clump * 0.38 + stone;
        const idx = (y * shSize + x) * 4;
        sd[idx] = Math.min(255, Math.round(70 + g * 38));
        sd[idx + 1] = Math.min(255, Math.round(66 + g * 34));
        sd[idx + 2] = Math.min(255, Math.round(58 + g * 28));
        sd[idx + 3] = 255;
      }
    }
    sCtx.putImageData(sImg, 0, 0);
    const shoulderMap = resources.trackTexture(new THREE.CanvasTexture(shCanvas));
    shoulderMap.wrapS = THREE.RepeatWrapping;
    shoulderMap.wrapT = THREE.RepeatWrapping;
    shoulderMap.colorSpace = THREE.SRGBColorSpace;
    shoulderMap.anisotropy = maxAnisotropy;

    return { normalMap, roughnessMap, shoulderMap };
  }

  static createRoadTextures(
    resources: ResourceManager,
    maxAnisotropy: number,
    size = 768,
  ): RoadTextureSet {
    const rand = createHash(42);
    const heightField = new Float32Array(size * size);
    const scale = size / 512;

    // 1. High-resolution Albedo Color Map (multi-scale mineral aggregate + tyre wear + tar seams + weathered paint)
    const colorCanvas = document.createElement('canvas');
    colorCanvas.width = size;
    colorCanvas.height = size;
    const cCtx = colorCanvas.getContext('2d')!;

    cCtx.fillStyle = '#26292e';
    cCtx.fillRect(0, 0, size, size);

    const img = cCtx.getImageData(0, 0, size, size);
    const px = img.data;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const v = y / size;
        const fine = rand(x, y);
        const med = rand(Math.floor(x * 0.45), Math.floor(y * 0.45));
        const coarse = rand(Math.floor(x * 0.16), Math.floor(y * 0.16));
        const pebble = fine > 0.94 ? 0.16 : 0;
        const grain = fine * 0.48 + med * 0.34 + coarse * 0.18 + pebble;
        heightField[y * size + x] = grain;

        // Subtle longitudinal tyre-polish grooves + center crown wear
        const trackA = Math.exp(-Math.pow((u - 0.27) * 10, 2));
        const trackB = Math.exp(-Math.pow((u - 0.73) * 10, 2));
        const wear = Math.max(trackA, trackB);

        // Subtle longitudinal hairline tar patch variation
        const seamMask = Math.exp(-Math.pow((u - 0.5) * 44, 2)) * (0.4 + 0.6 * Math.sin(v * Math.PI * 6));

        const base = 36 + (grain - 0.5) * 28 - wear * 9 - seamMask * 5;
        const warmTint = coarse * 3;
        const idx = (y * size + x) * 4;
        px[idx] = Math.max(12, Math.min(255, base + warmTint));
        px[idx + 1] = Math.max(12, Math.min(255, base + 1 + warmTint * 0.6));
        px[idx + 2] = Math.max(14, Math.min(255, base + 4));
        px[idx + 3] = 255;
      }
    }
    cCtx.putImageData(img, 0, 0);

    // Subtle weathered edge lines (off-white)
    const edgeOffset = Math.round(14 * scale);
    const edgeWidth = Math.round(10 * scale);
    const step = Math.max(4, Math.round(8 * scale));
    for (let y = 0; y < size; y += step) {
      const fade = 0.72 + rand(1, y) * 0.26;
      cCtx.fillStyle = `rgba(232, 234, 230, ${fade.toFixed(2)})`;
      cCtx.fillRect(edgeOffset, y, edgeWidth, step);
      cCtx.fillRect(size - edgeOffset - edgeWidth, y, edgeWidth, step);
    }

    // Center dashed golden-yellow alpine pass divider with aggregate wear stipple
    const dashStep = Math.round(128 * scale);
    const dashLen = Math.round(74 * scale);
    const dashW = Math.round(10 * scale);
    for (let y = Math.round(24 * scale); y < size; y += dashStep) {
      cCtx.fillStyle = 'rgba(242, 184, 36, 0.92)';
      cCtx.fillRect(size * 0.5 - dashW * 0.5, y, dashW, dashLen);
      cCtx.fillStyle = 'rgba(36, 39, 44, 0.3)';
      const stipples = Math.round(24 * scale);
      for (let s = 0; s < stipples; s++) {
        cCtx.fillRect(
          size * 0.5 - dashW * 0.5 + rand(s, y) * (dashW - 1),
          y + rand(y, s) * (dashLen - 2),
          Math.max(1, Math.round(2 * scale)),
          Math.max(1, Math.round(2 * scale)),
        );
      }
    }

    const colorMap = resources.trackTexture(new THREE.CanvasTexture(colorCanvas));
    colorMap.wrapS = THREE.RepeatWrapping;
    colorMap.wrapT = THREE.RepeatWrapping;
    colorMap.colorSpace = THREE.SRGBColorSpace;
    colorMap.anisotropy = maxAnisotropy;

    const aux = ProceduralTextures.createRoadAuxiliaryMaps(resources, maxAnisotropy, size, rand, heightField);
    return { colorMap, ...aux };
  }

  static createTerrainDetailTextures(
    resources: ResourceManager,
    maxAnisotropy: number,
    size = 512,
  ): TerrainDetailSet {
    const rand = createHash(108);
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
        const fine = rand(x, y);
        const tuft = rand(Math.floor(x * 0.25), Math.floor(y * 0.25));
        const patch = rand(Math.floor(x * 0.08), Math.floor(y * 0.08));
        const h = fine * 0.45 + tuft * 0.35 + patch * 0.20;
        heightField[y * size + x] = h;

        const shade = Math.max(0, Math.min(255, Math.round(212 + (h - 0.5) * 76)));
        const rough = Math.max(0, Math.min(255, Math.round((0.88 + (0.5 - h) * 0.18) * 255)));
        const idx = (y * size + x) * 4;
        cd[idx] = shade;
        cd[idx + 1] = Math.min(255, shade + 2);
        cd[idx + 2] = Math.max(0, shade - 3);
        cd[idx + 3] = 255;

        rd[idx] = rough;
        rd[idx + 1] = rough;
        rd[idx + 2] = rough;
        rd[idx + 3] = 255;
      }
    }
    cCtx.putImageData(cImg, 0, 0);
    rCtx.putImageData(rImg, 0, 0);

    const repeatCount = 110;
    const map = resources.trackTexture(new THREE.CanvasTexture(cCanvas));
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(repeatCount, repeatCount);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = maxAnisotropy;

    const roughnessMap = resources.trackTexture(new THREE.CanvasTexture(rCanvas));
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.repeat.set(repeatCount, repeatCount);
    roughnessMap.anisotropy = maxAnisotropy;

    const normalMap = buildNormalFromHeight(heightField, size, 2.2, resources);
    normalMap.repeat.set(repeatCount, repeatCount);
    normalMap.anisotropy = maxAnisotropy;

    return { map, normalMap, roughnessMap };
  }

  static createAvenueTextures(
    resources: ResourceManager,
    maxAnisotropy: number,
    size = 768,
  ): RoadTextureSet {
    const rand = createHash(77);
    const aux = ProceduralTextures.createRoadAuxiliaryMaps(resources, maxAnisotropy, size, rand);
    const scale = size / 512;

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#1f2228';
    ctx.fillRect(0, 0, size, size);

    const dots = Math.round(18000 * scale * scale);
    const dotSize = Math.max(1, Math.round(2 * scale));
    for (let i = 0; i < dots; i++) {
      const v = 25 + Math.floor(rand(i, i * 0.3) * 20);
      ctx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
      ctx.fillRect(rand(i, 1) * size, rand(i, 2) * size, dotSize, dotSize);
    }

    // Crisp urban boulevard edge lines + double solid center divider
    const edgeOff = Math.round(14 * scale);
    const edgeW = Math.round(8 * scale);
    ctx.fillStyle = '#e8ecf2';
    ctx.fillRect(edgeOff, 0, edgeW, size);
    ctx.fillRect(size - edgeOff - edgeW, 0, edgeW, size);
    ctx.fillStyle = '#f2b705';
    const cW = Math.round(6 * scale);
    ctx.fillRect(size * 0.5 - Math.round(10 * scale), 0, cW, size);
    ctx.fillRect(size * 0.5 + Math.round(4 * scale), 0, cW, size);

    const colorMap = resources.trackTexture(new THREE.CanvasTexture(canvas));
    colorMap.wrapS = THREE.RepeatWrapping;
    colorMap.wrapT = THREE.RepeatWrapping;
    colorMap.colorSpace = THREE.SRGBColorSpace;
    colorMap.anisotropy = maxAnisotropy;

    return {
      colorMap,
      normalMap: aux.normalMap,
      roughnessMap: aux.roughnessMap,
      shoulderMap: aux.shoulderMap,
    };
  }

  static createCobbleTextures(
    resources: ResourceManager,
    maxAnisotropy: number,
    size = 768,
  ): RoadTextureSet {
    const rand = createHash(202);
    const heightField = new Float32Array(size * size);
    const scale = size / 512;

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#3f382f';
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

        // Subtle stone top bevel highlight
        ctx.fillStyle = 'rgba(255, 245, 230, 0.08)';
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
            heightField[py * size + px] = hVal * (0.55 + 0.45 * bevel) + rand(px, py) * 0.06;
          }
        }
      }
    }

    const colorMap = resources.trackTexture(new THREE.CanvasTexture(canvas));
    colorMap.wrapS = THREE.RepeatWrapping;
    colorMap.wrapT = THREE.RepeatWrapping;
    colorMap.colorSpace = THREE.SRGBColorSpace;
    colorMap.anisotropy = maxAnisotropy;

    const normalMap = buildNormalFromHeight(heightField, size, 3.2, resources);
    normalMap.anisotropy = maxAnisotropy;
    const aux = ProceduralTextures.createRoadAuxiliaryMaps(resources, maxAnisotropy, size, rand, heightField);

    return {
      colorMap,
      normalMap,
      roughnessMap: aux.roughnessMap,
      shoulderMap: aux.shoulderMap,
    };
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
