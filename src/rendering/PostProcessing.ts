import { N8AOPostPass } from 'n8ao';
import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import * as THREE from 'three';
import { GameSettings, QUALITY_CONFIG } from '../config/GameConfig';

export class PostProcessing {
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private n8aoPass: N8AOPostPass | null = null;
  private effectPass: EffectPass | null = null;
  private enabled = false;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
    settings: GameSettings,
  ) {
    this.rebuild(settings);
  }

  rebuild(settings: GameSettings): void {
    this.dispose();
    this.enabled = settings.postprocessing && settings.quality !== 'battery';
    if (!this.enabled) return;

    const q = QUALITY_CONFIG[settings.quality];
    this.composer = new EffectComposer(this.renderer, {
      frameBufferType: THREE.HalfFloatType,
    });

    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);

    if (settings.ambientOcclusion && q.n8ao) {
      this.n8aoPass = new N8AOPostPass(
        this.scene,
        this.camera,
        window.innerWidth,
        window.innerHeight,
      );
      this.n8aoPass.configuration.aoRadius = 2.6;
      this.n8aoPass.configuration.intensity = 1.45;
      this.n8aoPass.configuration.halfRes = true;
      this.n8aoPass.setQualityMode('Performance');
      this.composer.addPass(this.n8aoPass);
    }

    const effects = [];

    if (q.bloom) {
      effects.push(
        new BloomEffect({
          mipmapBlur: true,
          luminanceThreshold: 1.02,
          luminanceSmoothing: 0.28,
          intensity: 0.42,
          resolutionScale: settings.quality === 'adaptive' ? 0.5 : 1.0,
        }),
      );
    }

    if (q.smaa) {
      effects.push(new SMAAEffect({ preset: SMAAPreset.MEDIUM }));
    }

    effects.push(new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }));
    effects.push(new VignetteEffect({ eskil: false, offset: 0.26, darkness: 0.32 }));

    this.effectPass = new EffectPass(this.camera, ...effects);
    this.composer.addPass(this.effectPass);
  }

  render(dt: number): void {
    if (this.enabled && this.composer) {
      this.composer.render(dt);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  resize(width: number, height: number): void {
    if (this.composer) {
      this.composer.setSize(width, height, false);
    }
  }

  dispose(): void {
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
    this.renderPass = null;
    this.n8aoPass = null;
    this.effectPass = null;
  }
}
