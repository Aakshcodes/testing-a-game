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

export class VehicleEffects {
  readonly mesh: THREE.InstancedMesh;
  private particles: Particle[] = [];
  private cursor = 0;
  private readonly maxParticles = 120;
  private dummy = new THREE.Object3D();

  constructor(resources: ResourceManager) {
    const geo = resources.trackGeometry(new THREE.IcosahedronGeometry(0.32, 1));
    const mat = resources.trackMaterial(
      new THREE.MeshBasicMaterial({
        color: 0xd8dde5,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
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
    p.pos.y += 0.12;
    p.vel.set((Math.random() - 0.5) * 1.4, 0.7 + Math.random() * 0.9, (Math.random() - 0.5) * 1.4);
    p.age = 0;
    p.maxAge = 0.5 + Math.random() * 0.45;
    p.scale = 0.45 + intensity * 0.85;
  }

  update(dt: number): void {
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
      const s = p.scale * (0.6 + t * 2.1) * (1 - t * 0.65);
      this.dummy.position.copy(p.pos);
      this.dummy.scale.set(s, s * 0.7, s);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }

    if (anyChanged) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
