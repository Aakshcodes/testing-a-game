import * as THREE from 'three';
import { WeatherModeId } from '../config/GameConfig';
import { ResourceManager } from '../optimization/ResourceManager';

export class WeatherSystem {
  readonly rainPoints: THREE.Points;
  wetness = 0;
  windStrength = 1.0;

  private rainCount: number;
  private readonly boxSize = 70;
  private readonly boxHeight = 36;
  private positions: Float32Array;
  private active = false;

  constructor(resources: ResourceManager, rainCount = 1200) {
    this.rainCount = rainCount;
    this.positions = new Float32Array(this.rainCount * 3);
    for (let i = 0; i < this.rainCount; i++) {
      this.positions[i * 3] = (Math.random() - 0.5) * this.boxSize;
      this.positions[i * 3 + 1] = Math.random() * this.boxHeight;
      this.positions[i * 3 + 2] = (Math.random() - 0.5) * this.boxSize;
    }

    const geo = resources.trackGeometry(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));

    const mat = resources.trackMaterial(
      new THREE.PointsMaterial({
        color: 0xcbe3ff,
        size: 0.18,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      }),
    );

    this.rainPoints = new THREE.Points(geo, mat);
    this.rainPoints.frustumCulled = false;
    this.rainPoints.visible = false;
    this.rainPoints.name = 'RainParticles';
  }

  setWeather(mode: WeatherModeId): void {
    this.active = mode === 'rain';
    this.rainPoints.visible = this.active;
  }

  update(mode: WeatherModeId, focusPos: THREE.Vector3, dt: number): void {
    const targetWet = mode === 'rain' ? 1.0 : 0.0;
    this.wetness += (targetWet - this.wetness) * (1 - Math.exp(-0.5 * dt));

    const targetWind = mode === 'rain' ? 2.1 : mode === 'overcast' ? 1.45 : 1.0;
    this.windStrength += (targetWind - this.windStrength) * (1 - Math.exp(-1.5 * dt));

    if (!this.active) return;

    this.rainPoints.position.set(focusPos.x, focusPos.y - 4, focusPos.z);

    const attr = this.rainPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    const fallSpeed = 28 * dt;
    const windDrift = 3.5 * dt;

    for (let i = 0; i < this.rainCount; i++) {
      let x = this.positions[i * 3] + windDrift;
      let y = this.positions[i * 3 + 1] - fallSpeed;
      if (y < 0) {
        y += this.boxHeight;
        x = (Math.random() - 0.5) * this.boxSize;
      }
      if (x > this.boxSize * 0.5) x -= this.boxSize;
      this.positions[i * 3] = x;
      this.positions[i * 3 + 1] = y;
    }
    attr.needsUpdate = true;
  }
}
