import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { RoadGenerator } from '../environment/RoadGenerator';
import { ResourceManager } from '../optimization/ResourceManager';
import { PhysicsWorld } from '../physics/PhysicsWorld';

interface TrafficAgent {
  mesh: THREE.Group;
  body: RAPIER.RigidBody;
  progressDist: number;
  laneOffset: number;
  baseSpeed: number;
  currentSpeed: number;
  direction: 1 | -1;
}

const TRAFFIC_COLORS = [0x3b6998, 0xd9d9d9, 0x2c353d, 0x8f2d36, 0x4b6e58, 0xc7923e];

export class TrafficAI {
  readonly group = new THREE.Group();
  private agents: TrafficAgent[] = [];
  private road: RoadGenerator;
  private physics: PhysicsWorld;
  private enabled = true;

  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpNextPos = new THREE.Vector3();
  private readonly tmpDummy = new THREE.Object3D();

  constructor(road: RoadGenerator, physics: PhysicsWorld, resources: ResourceManager, count = 6) {
    this.group.name = 'TrafficAI';
    this.road = road;
    this.physics = physics;

    const bodyGeo = resources.trackGeometry(new THREE.BoxGeometry(1.85, 0.72, 4.2));
    const cabinGeo = resources.trackGeometry(new THREE.BoxGeometry(1.55, 0.52, 2.0));
    const wheelGeo = resources.trackGeometry(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 12));
    wheelGeo.rotateZ(Math.PI / 2);

    const trimMat = resources.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x16191f, roughness: 0.7 }),
    );
    const glassMat = resources.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x1a2634, roughness: 0.2, metalness: 0.7 }),
    );

    for (let i = 0; i < count; i++) {
      const car = new THREE.Group();
      const paint = resources.trackMaterial(
        new THREE.MeshStandardMaterial({
          color: TRAFFIC_COLORS[i % TRAFFIC_COLORS.length],
          roughness: 0.35,
          metalness: 0.45,
        }),
      );

      const chassis = new THREE.Mesh(bodyGeo, paint);
      chassis.position.y = 0.56;
      chassis.castShadow = true;
      chassis.receiveShadow = true;

      const cabin = new THREE.Mesh(cabinGeo, glassMat);
      cabin.position.set(0, 1.12, -0.15);
      cabin.castShadow = true;

      car.add(chassis, cabin);

      const wheelOffsets: [number, number, number][] = [
        [0.85, 0.34, 1.3],
        [-0.85, 0.34, 1.3],
        [0.85, 0.34, -1.3],
        [-0.85, 0.34, -1.3],
      ];
      for (const [wx, wy, wz] of wheelOffsets) {
        const w = new THREE.Mesh(wheelGeo, trimMat);
        w.position.set(wx, wy, wz);
        car.add(w);
      }

      const direction: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const laneOffset = direction === 1 ? 2.6 : -2.6;
      const progressDist = ((i + 0.5) / count) * road.totalLength;

      const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased();
      const body = physics.world.createRigidBody(bodyDesc);
      const colDesc = RAPIER.ColliderDesc.cuboid(0.92, 0.6, 2.1)
        .setTranslation(0, 0.7, 0)
        .setFriction(0.5)
        .setRestitution(0.2);
      physics.world.createCollider(colDesc, body);

      this.group.add(car);
      this.agents.push({
        mesh: car,
        body,
        progressDist,
        laneOffset,
        baseSpeed: 13 + (i % 3) * 2.5,
        currentSpeed: 14,
        direction,
      });
    }

    this.stepPhysics(0, null);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.group.visible = enabled;
    for (const a of this.agents) {
      a.body.setEnabled(enabled);
    }
  }

  stepPhysics(dt: number, playerPos: THREE.Vector3 | null): void {
    if (!this.enabled) return;
    const total = this.road.totalLength;
    const samples = this.road.samples;
    const n = samples.length;

    for (const a of this.agents) {
      let targetSpeed = a.baseSpeed;
      this.sampleRoadAtDistance(a.progressDist, a.laneOffset, this.tmpPos);

      // Slow down if close to player car
      if (playerPos) {
        const distToPlayer = this.tmpPos.distanceTo(playerPos);
        if (distToPlayer < 14) {
          targetSpeed = 0;
        } else if (distToPlayer < 26) {
          targetSpeed = a.baseSpeed * 0.45;
        }
      }

      a.currentSpeed += (targetSpeed - a.currentSpeed) * (1 - Math.exp(-3.5 * Math.max(dt, 0.001)));
      const nextDist = a.progressDist + a.direction * a.currentSpeed * dt;

      if (this.road.closedLoop) {
        a.progressDist = ((nextDist % total) + total) % total;
      } else {
        const minEdge = 24;
        const maxEdge = Math.max(minEdge + 10, total - 24);
        if (nextDist >= maxEdge) {
          a.progressDist = maxEdge;
          a.direction = -1;
          a.laneOffset = -Math.abs(a.laneOffset);
        } else if (nextDist <= minEdge) {
          a.progressDist = minEdge;
          a.direction = 1;
          a.laneOffset = Math.abs(a.laneOffset);
        } else {
          a.progressDist = nextDist;
        }
      }

      this.sampleRoadAtDistance(a.progressDist, a.laneOffset, this.tmpPos);
      const aheadRaw = a.progressDist + a.direction * 3.0;
      const aheadDist = this.road.closedLoop
        ? ((aheadRaw % total) + total) % total
        : Math.max(0, Math.min(total, aheadRaw));
      this.sampleRoadAtDistance(aheadDist, a.laneOffset, this.tmpNextPos);

      this.tmpDummy.position.copy(this.tmpPos);
      this.tmpDummy.lookAt(this.tmpNextPos);

      // Snap rigid body & visual mesh
      a.body.setNextKinematicTranslation({ x: this.tmpPos.x, y: this.tmpPos.y, z: this.tmpPos.z });
      a.body.setNextKinematicRotation({
        x: this.tmpDummy.quaternion.x,
        y: this.tmpDummy.quaternion.y,
        z: this.tmpDummy.quaternion.z,
        w: this.tmpDummy.quaternion.w,
      });
      a.mesh.position.copy(this.tmpPos);
      a.mesh.quaternion.copy(this.tmpDummy.quaternion);
    }
    void n;
  }

  getMapPositions(): { x: number; z: number }[] {
    if (!this.enabled) return [];
    return this.agents.map((a) => ({ x: a.mesh.position.x, z: a.mesh.position.z }));
  }

  private sampleRoadAtDistance(dist: number, laneOffset: number, out: THREE.Vector3): void {
    const samples = this.road.samples;
    const n = samples.length;
    if (n === 0) return;

    const clamped = Math.max(0, Math.min(this.road.totalLength, dist));
    const fIdx = (clamped / Math.max(1, this.road.totalLength)) * (this.road.closedLoop ? n : n - 1);
    const i0 = Math.min(n - 1, Math.floor(fIdx));
    const i1 = this.road.closedLoop ? (i0 + 1) % n : Math.min(n - 1, i0 + 1);
    const frac = fIdx - Math.floor(fIdx);

    const s0 = samples[i0];
    const s1 = samples[i1];
    out.lerpVectors(s0.position, s1.position, frac);
    out.addScaledVector(s0.right, laneOffset);
  }

  dispose(): void {
    for (const a of this.agents) {
      if (this.physics.world.bodies.contains(a.body.handle)) {
        this.physics.world.removeRigidBody(a.body);
      }
    }
    this.agents = [];
  }
}
