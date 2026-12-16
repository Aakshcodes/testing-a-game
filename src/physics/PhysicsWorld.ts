import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';

export class PhysicsWorld {
  readonly world: RAPIER.World;
  readonly eventQueue: RAPIER.EventQueue;
  private worldColliders: RAPIER.Collider[] = [];
  private worldBodies: RAPIER.RigidBody[] = [];

  private constructor() {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.eventQueue = new RAPIER.EventQueue(true);
  }

  static async create(): Promise<PhysicsWorld> {
    await RAPIER.init();
    return new PhysicsWorld();
  }

  step(fixedDt: number): void {
    this.world.timestep = fixedDt;
    this.world.step(this.eventQueue);
  }

  addStaticTrimesh(geometry: THREE.BufferGeometry, friction = 1.0, restitution = 0.05): RAPIER.Collider | null {
    const pos = geometry.getAttribute('position');
    if (!pos) return null;

    const vertices = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      vertices[i * 3] = pos.getX(i);
      vertices[i * 3 + 1] = pos.getY(i);
      vertices[i * 3 + 2] = pos.getZ(i);
    }

    let indices: Uint32Array;
    if (geometry.index) {
      const idx = geometry.index;
      indices = new Uint32Array(idx.count);
      for (let i = 0; i < idx.count; i++) {
        indices[i] = idx.getX(i);
      }
    } else {
      indices = new Uint32Array(pos.count);
      for (let i = 0; i < pos.count; i++) {
        indices[i] = i;
      }
    }

    const bodyDesc = RAPIER.RigidBodyDesc.fixed();
    const body = this.world.createRigidBody(bodyDesc);
    const colDesc = RAPIER.ColliderDesc.trimesh(vertices, indices)
      .setFriction(friction)
      .setRestitution(restitution);
    const collider = this.world.createCollider(colDesc, body);

    this.worldBodies.push(body);
    this.worldColliders.push(collider);
    return collider;
  }

  addStaticBox(
    hx: number,
    hy: number,
    hz: number,
    position: THREE.Vector3,
    quaternion?: THREE.Quaternion,
    friction = 0.6,
    restitution = 0.25,
  ): RAPIER.Collider {
    const bodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(position.x, position.y, position.z);
    if (quaternion) {
      bodyDesc.setRotation({ x: quaternion.x, y: quaternion.y, z: quaternion.z, w: quaternion.w });
    }
    const body = this.world.createRigidBody(bodyDesc);
    const colDesc = RAPIER.ColliderDesc.cuboid(hx, hy, hz).setFriction(friction).setRestitution(restitution);
    const collider = this.world.createCollider(colDesc, body);
    this.worldBodies.push(body);
    this.worldColliders.push(collider);
    return collider;
  }

  clearStaticWorld(): void {
    for (const body of this.worldBodies) {
      if (this.world.bodies.contains(body.handle)) {
        this.world.removeRigidBody(body);
      }
    }
    this.worldBodies = [];
    this.worldColliders = [];
  }

  get staticColliderCount(): number {
    return this.worldColliders.length;
  }

  dispose(): void {
    this.clearStaticWorld();
    this.eventQueue.free();
    this.world.free();
  }
}
