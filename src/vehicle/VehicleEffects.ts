import * as THREE from 'three';
import { ResourceManager } from '../optimization/ResourceManager';

interface Particle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  scale: number;
}

function createSoftSmokeTexture(resources: ResourceManager): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.06, size / 2, size / 2, size * 0.48);
  grad.addColorStop(0, 'rgba(235, 240, 246, 0.72)');
  grad.addColorStop(0.45, 'rgba(220, 226, 234, 0.36)');
  grad.addColorStop(1, 'rgba(210, 218, 228, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = resources.trackTexture(new THREE.CanvasTexture(canvas));
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class VehicleEffects {
  readonly mesh: THREE.InstancedMesh;
  private particles: Particle[] = [];
  private cursor = 0;
  private readonly maxParticles = 120;
  private dummy = new THREE.Object3D();

  constructor(resources: ResourceManager) {
    const geo = resources.trackGeometry(new THREE.PlaneGeometry(1.0, 1.0));
    const mat = resources.trackMaterial(
      new THREE.MeshBasicMaterial({
        map: createSoftSmokeTexture(resources),
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );

    this.mesh = new THREE.InstancedMesh(geo, mat, this.maxParticles);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'TyreSmokePool';

    for (let i = 0; i < this.maxParticles; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(0, -500, 0),
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 0.8,
        scale: 0,
      });
      this.dummy.position.set(0, -500, 0);
      this.dummy.scale.set(0.001, 0.001, 0.001);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  emitSmoke(origin: THREE.Vector3, intensity: number): void {
    if (intensity <= 0.05) return;
    const p = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % this.maxParticles;

    p.active = true;
    p.pos.copy(origin);
    p.pos.y += 0.14;
    p.vel.set((Math.random() - 0.5) * 1.4, 0.75 + Math.random() * 0.9, (Math.random() - 0.5) * 1.4);
    p.age = 0;
    p.maxAge = 0.55 + Math.random() * 0.45;
    p.scale = 0.65 + intensity * 1.05;
  }

  update(dt: number, cameraPos?: THREE.Vector3): void {
    let anyChanged = false;
    for (let i = 0; i < this.maxParticles; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyChanged = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        this.dummy.position.set(0, -500, 0);
        this.dummy.scale.set(0.001, 0.001, 0.001);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }

      p.pos.addScaledVector(p.vel, dt);
      const t = p.age / p.maxAge;
      const s = p.scale * (0.65 + t * 2.3) * (1 - t * 0.68);
      this.dummy.position.copy(p.pos);
      if (cameraPos) {
        this.dummy.lookAt(cameraPos);
      } else {
        this.dummy.rotation.set(-Math.PI / 2, 0, 0);
      }
      this.dummy.scale.set(s, s, s);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }

    if (anyChanged) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
