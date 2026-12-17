import * as THREE from 'three';
import { GameSettings, QUALITY_CONFIG } from '../config/GameConfig';

export class Renderer {
  readonly webgl: THREE.WebGLRenderer;
  readonly maxAnisotropy: number;
  private adaptiveScale = 1.0;

  constructor(container: HTMLElement, settings: GameSettings) {
    if (!Renderer.isWebGL2Available()) {
      throw new Error('WebGL 2 is not available on this device or browser.');
    }

    this.webgl = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
      depth: true,
    });

    this.webgl.domElement.className = 'game-canvas';
    this.webgl.outputColorSpace = THREE.SRGBColorSpace;
    this.webgl.toneMapping = THREE.ACESFilmicToneMapping;
    this.webgl.toneMappingExposure = 1.06;
    this.webgl.shadowMap.enabled = settings.shadows;
    this.webgl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.maxAnisotropy = Math.min(16, this.webgl.capabilities.getMaxAnisotropy());

    this.webgl.domElement.addEventListener('webglcontextlost', this.onContextLost, false);
    this.webgl.domElement.addEventListener('webglcontextrestored', this.onContextRestored, false);

    this.applySettings(settings);
    container.appendChild(this.webgl.domElement);
  }

  private readonly onContextLost = (e: Event): void => {
    e.preventDefault();
  };

  private readonly onContextRestored = (): void => {
    this.webgl.setSize(window.innerWidth, window.innerHeight, false);
  };

  static isWebGL2Available(): boolean {
    try {
      const canvas = document.createElement('canvas');
      return !!(window.WebGL2RenderingContext && canvas.getContext('webgl2'));
    } catch {
      return false;
    }
  }

  private computeBudgetDpr(settings: GameSettings): number {
    const q = QUALITY_CONFIG[settings.quality];
    const baseDpr = Math.min(window.devicePixelRatio || 1, q.dprCap);
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const maxBudgetDpr = Math.sqrt(q.maxPixels / (w * h));
    const clamped = Math.min(baseDpr, maxBudgetDpr);
    const scaled = clamped * (settings.quality === 'adaptive' ? this.adaptiveScale : 1.0);
    return Math.max(0.55, Math.min(q.dprCap, scaled));
  }

  applySettings(settings: GameSettings): void {
    this.webgl.setPixelRatio(this.computeBudgetDpr(settings));
    this.webgl.setSize(window.innerWidth, window.innerHeight, false);
    this.webgl.shadowMap.enabled = settings.shadows;
    const useComposer = settings.postprocessing && settings.quality !== 'battery';
    this.webgl.toneMapping = useComposer ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    this.webgl.toneMappingExposure = useComposer ? 1.06 : 1.12;
  }

  /**
   * Smoothly steps framebuffer resolution down before dropping scene detail when Adaptive is active.
   */
  getAdaptiveScale(): number {
    return this.adaptiveScale;
  }

  stepAdaptiveResolution(frameMs: number, settings: GameSettings): boolean {
    if (settings.quality !== 'adaptive') return false;
    let next = this.adaptiveScale;
    if (frameMs > 22.0) {
      next = Math.max(0.58, next - 0.05);
    } else if (frameMs < 14.5 && next < 1.0) {
      next = Math.min(1.0, next + 0.02);
    }
    if (Math.abs(next - this.adaptiveScale) >= 0.03) {
      this.adaptiveScale = next;
      this.applySettings(settings);
      return true;
    }
    return false;
  }

  resize(width: number, height: number, settings: GameSettings): void {
    this.webgl.setPixelRatio(this.computeBudgetDpr(settings));
    this.webgl.setSize(width, height, false);
  }

  dispose(): void {
    this.webgl.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.webgl.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.webgl.dispose();
    this.webgl.domElement.remove();
  }
}
