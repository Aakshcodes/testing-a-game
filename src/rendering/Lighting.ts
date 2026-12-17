import * as THREE from 'three';
import { GameSettings, QUALITY_CONFIG } from '../config/GameConfig';
import { SkyState } from './Sky';

export class Lighting {
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  private shadowRange = 95;

  constructor(scene: THREE.Scene, settings: GameSettings) {
    this.sunLight = new THREE.DirectionalLight(0xfff4de, 2.6);
    this.sunLight.castShadow = settings.shadows;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;

    const cam = this.sunLight.shadow.camera;
    cam.left = -this.shadowRange;
    cam.right = this.shadowRange;
    cam.top = this.shadowRange;
    cam.bottom = -this.shadowRange;
    cam.near = 10;
    cam.far = 380;

    this.hemiLight = new THREE.HemisphereLight(0x8bc2ee, 0x3a4632, 0.75);

    scene.add(this.sunLight, this.sunLight.target, this.hemiLight);
    this.applySettings(settings);
  }

  applySettings(settings: GameSettings): void {
    const q = QUALITY_CONFIG[settings.quality];
    this.sunLight.castShadow = settings.shadows;
    if (this.shadowRange !== q.shadowRange) {
      this.shadowRange = q.shadowRange;
      const cam = this.sunLight.shadow.camera;
      cam.left = -this.shadowRange;
      cam.right = this.shadowRange;
      cam.top = this.shadowRange;
      cam.bottom = -this.shadowRange;
      cam.updateProjectionMatrix();
    }
    if (
      this.sunLight.shadow.mapSize.width !== q.shadowMapSize ||
      this.sunLight.shadow.mapSize.height !== q.shadowMapSize
    ) {
      this.sunLight.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
  }

  syncWithSky(sky: SkyState): void {
    this.sunLight.color.copy(sky.sunColor);
    this.sunLight.intensity = sky.sunIntensity;
    this.hemiLight.color.copy(sky.hemiSkyColor);
    this.hemiLight.groundColor.copy(sky.hemiGroundColor);
    this.hemiLight.intensity = sky.hemiIntensity;
  }

  updateFollowTarget(targetPos: THREE.Vector3, sunDirection: THREE.Vector3): void {
    // Snap shadow camera center to world texels to eliminate shadow swimming
    const texelSize = (this.shadowRange * 2) / Math.max(1024, this.sunLight.shadow.mapSize.width);
    const sx = Math.round(targetPos.x / texelSize) * texelSize;
    const sy = Math.round(targetPos.y / texelSize) * texelSize;
    const sz = Math.round(targetPos.z / texelSize) * texelSize;

    this.sunLight.target.position.set(sx, sy, sz);
    this.sunLight.position
      .set(sx, sy, sz)
      .addScaledVector(sunDirection, 160);
    this.sunLight.target.updateMatrixWorld();
  }
}
