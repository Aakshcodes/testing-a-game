import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { RoadGenerator } from '../environment/RoadGenerator';
import { ResourceManager } from '../optimization/ResourceManager';
import { PhysicsWorld } from '../physics/PhysicsWorld';

interface TrafficAgent {
  mesh: THREE.Group;
  wheels: THREE.Mesh[];
  body: RAPIER.RigidBody;
  progressDist: number;
  laneOffset: number;
  baseSpeed: number;
  currentSpeed: number;
  direction: 1 | -1;
  prevPos: THREE.Vector3;
  currPos: THREE.Vector3;
  prevQuat: THREE.Quaternion;
  currQuat: THREE.Quaternion;
  wheelAngle: number;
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
  private readonly tmpQuat = new THREE.Quaternion();

  constructor(road: RoadGenerator, physics: PhysicsWorld, resources: ResourceManager, count = 6) {
    this.group.name = 'TrafficAI';
    this.road = road;
    this.physics = physics;

    const bodyGeo = resources.trackGeometry(new THREE.BoxGeometry(1.88, 0.54, 4.3));
    const hoodGeo = resources.trackGeometry(new THREE.BoxGeometry(1.78, 0.16, 1.35));
    const cabinGeo = resources.trackGeometry(new THREE.BoxGeometry(1.52, 0.50, 2.05));
    const roofGeo = resources.trackGeometry(new THREE.BoxGeometry(1.44, 0.08, 1.45));
    const bumperGeo = resources.trackGeometry(new THREE.BoxGeometry(1.92, 0.22, 0.18));
    const grilleGeo = resources.trackGeometry(new THREE.BoxGeometry(0.95, 0.22, 0.08));
    const wheelGeo = resources.trackGeometry(new THREE.CylinderGeometry(0.35, 0.35, 0.25, 16));
    wheelGeo.rotateZ(Math.PI / 2);

    const trimMat = resources.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x16191f, roughness: 0.65, metalness: 0.2 }),
    );
    const glassMat = resources.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x152230, roughness: 0.12, metalness: 0.85 }),
    );
    const headLightMat = resources.trackMaterial(
      new THREE.MeshBasicMaterial({ color: 0xfff3d4 }),
    );
    const tailLightMat = resources.trackMaterial(
      new THREE.MeshBasicMaterial({ color: 0xff2828 }),
    );
    const lampGeo = resources.trackGeometry(new THREE.BoxGeometry(0.34, 0.13, 0.08));

    for (let i = 0; i < count; i++) {
      const car = new THREE.Group();
      const paint = resources.trackMaterial(
        new THREE.MeshStandardMaterial({
          color: TRAFFIC_COLORS[i % TRAFFIC_COLORS.length],
          roughness: 0.24,
          metalness: 0.62,
          envMapIntensity: 1.25,
        }),
      );

      const chassis = new THREE.Mesh(bodyGeo, paint);
      chassis.position.y = 0.52;
      chassis.castShadow = true;
      chassis.receiveShadow = true;

      const hood = new THREE.Mesh(hoodGeo, paint);
      hood.position.set(0, 0.82, 1.28);
      hood.rotation.x = 0.08;
      hood.castShadow = true;

      const cabin = new THREE.Mesh(cabinGeo, glassMat);
      cabin.position.set(0, 1.04, -0.2);
      cabin.castShadow = true;

      const roof = new THREE.Mesh(roofGeo, paint);
      roof.position.set(0, 1.31, -0.24);
      roof.castShadow = true;

      const frontBumper = new THREE.Mesh(bumperGeo, trimMat);
      frontBumper.position.set(0, 0.34, 2.15);
      const rearBumper = new THREE.Mesh(bumperGeo, trimMat);
      rearBumper.position.set(0, 0.36, -2.15);
      const grille = new THREE.Mesh(grilleGeo, trimMat);
      grille.position.set(0, 0.56, 2.16);

      const hlL = new THREE.Mesh(lampGeo, headLightMat);
      hlL.position.set(-0.66, 0.58, 2.16);
      const hlR = new THREE.Mesh(lampGeo, headLightMat);
      hlR.position.set(0.66, 0.58, 2.16);
      const tlL = new THREE.Mesh(lampGeo, tailLightMat);
      tlL.position.set(-0.64, 0.62, -2.16);
      const tlR = new THREE.Mesh(lampGeo, tailLightMat);
      tlR.position.set(0.64, 0.62, -2.16);

      car.add(chassis, hood, cabin, roof, frontBumper, rearBumper, grille, hlL, hlR, tlL, tlR);

      const wheels: THREE.Mesh[] = [];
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
        wheels.push(w);
      }

      const direction: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const laneOffset = direction === 1 ? 2.5 : -2.5;
      // Keep first 110m from start grid completely clear
      const safeStart = 110;
      const span = Math.max(200, road.totalLength - safeStart * 1.4);
      const progressDist = safeStart + ((i + 0.3) / count) * span;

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
        wheels,
        body,
        progressDist,
        laneOffset,
        baseSpeed: 13 + (i % 3) * 2.5,
        currentSpeed: 14,
        direction,
        prevPos: new THREE.Vector3(),
        currPos: new THREE.Vector3(),
        prevQuat: new THREE.Quaternion(),
        currQuat: new THREE.Quaternion(),
        wheelAngle: 0,
      });
    }

    this.stepPhysics(0, null);
    for (const a of this.agents) {
      a.prevPos.copy(a.currPos);
      a.prevQuat.copy(a.currQuat);
    }
    this.updateRender(1);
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

    for (const a of this.agents) {
      a.prevPos.copy(a.currPos);
      a.prevQuat.copy(a.currQuat);

      let targetSpeed = a.baseSpeed;
      this.sampleRoadAtDistance(a.progressDist, a.laneOffset, this.tmpPos);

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

      a.body.setNextKinematicTranslation({ x: this.tmpPos.x, y: this.tmpPos.y, z: this.tmpPos.z });
      a.body.setNextKinematicRotation({
        x: this.tmpDummy.quaternion.x,
        y: this.tmpDummy.quaternion.y,
        z: this.tmpDummy.quaternion.z,
        w: this.tmpDummy.quaternion.w,
      });
      a.currPos.copy(this.tmpPos);
      a.currQuat.copy(this.tmpDummy.quaternion);
      a.wheelAngle = (a.wheelAngle + (a.currentSpeed / 0.34) * dt) % (Math.PI * 2);
    }
  }

  updateRender(alpha: number): void {
    if (!this.enabled) return;
    for (const a of this.agents) {
      a.mesh.position.lerpVectors(a.prevPos, a.currPos, alpha);
      this.tmpQuat.slerpQuaternions(a.prevQuat, a.currQuat, alpha);
      a.mesh.quaternion.copy(this.tmpQuat);
      for (const w of a.wheels) {
        w.rotation.x = a.wheelAngle;
      }
    }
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
