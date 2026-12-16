import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { VEHICLE_ROSTER, VehicleSpec } from '../config/GameConfig';
import { AssetManager } from '../core/AssetManager';
import { DrivingInput } from '../core/InputManager';
import { ResourceManager } from '../optimization/ResourceManager';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { ProceduralTextures } from '../rendering/ProceduralTextures';
import { EnginePhysics } from './EnginePhysics';
import { Transmission } from './Transmission';
import { VehicleEffects } from './VehicleEffects';

export interface VehicleTelemetry {
  speedKmh: number;
  forwardSpeedMps: number;
  rpm: number;
  gear: string;
  slipRatio: number;
  isDrifting: boolean;
  wheelsInContact: number;
  steeringAngle: number;
  throttle: number;
  braking: boolean;
}

export class Vehicle {
  readonly root = new THREE.Group();
  readonly chassisGroup = new THREE.Group();
  readonly chassisBody: RAPIER.RigidBody;
  readonly controller: RAPIER.DynamicRayCastVehicleController;
  readonly engine = new EnginePhysics();
  readonly transmission = new Transmission();
  readonly effects: VehicleEffects;
  readonly spec: VehicleSpec;

  private readonly chassisCenterHeight: number;
  private physics: PhysicsWorld;

  private tailMaterials: THREE.MeshStandardMaterial[] = [];
  private ledMaterials: THREE.MeshStandardMaterial[] = [];
  private headlightSpotLeft!: THREE.SpotLight;
  private headlightSpotRight!: THREE.SpotLight;
  private contactShadowMesh!: THREE.Mesh;

  private wheelGroups: THREE.Group[] = [];
  private wheelSpinNodes: THREE.Object3D[] = [];
  private wheelLocalAnchors: THREE.Vector3[] = [];
  private wheelSpinAngles = [0, 0, 0, 0];
  private hasSeparateWheels = false;

  private prevPos = new THREE.Vector3();
  private prevQuat = new THREE.Quaternion();
  private currPos = new THREE.Vector3();
  private currQuat = new THREE.Quaternion();

  private currentSteer = 0;
  private headlightsOn = false;
  private slipRatio = 0;
  private isDrifting = false;
  private wheelsInContact = 4;
  private lastBraking = false;
  private lastThrottle = 0;
  private smokeTimer = 0;

  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpVel = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpSteerQuat = new THREE.Quaternion();
  private readonly tmpSpinQuat = new THREE.Quaternion();
  private readonly axisY = new THREE.Vector3(0, 1, 0);
  private readonly axisX = new THREE.Vector3(1, 0, 0);

  constructor(
    spec: VehicleSpec | undefined,
    spawnPos: THREE.Vector3,
    spawnQuat: THREE.Quaternion,
    assets: AssetManager,
    physics: PhysicsWorld,
    resources: ResourceManager,
  ) {
    this.spec = spec ?? VEHICLE_ROSTER[0];
    this.physics = physics;
    this.effects = new VehicleEffects(resources);
    this.chassisCenterHeight = this.spec.modelName === 'Vela_GT' ? 0.48 : 0.62;

    // 1. Dynamic chassis RigidBody
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(spawnPos.x, spawnPos.y + this.chassisCenterHeight, spawnPos.z)
      .setRotation({ x: spawnQuat.x, y: spawnQuat.y, z: spawnQuat.z, w: spawnQuat.w })
      .setLinearDamping(0.04)
      .setAngularDamping(0.35)
      .setCanSleep(false)
      .setCcdEnabled(true);

    this.chassisBody = physics.world.createRigidBody(bodyDesc);

    const halfW = this.spec.trackWidth * 0.52;
    const halfH = this.spec.modelName === 'Vela_GT' ? 0.26 : 0.42;
    const halfL = (this.spec.targetLengthMeters ?? 4.24) * 0.48;
    const volume = halfW * 2 * (halfH * 2) * (halfL * 2);
    const density = this.spec.massKg / volume;

    const colliderDesc = RAPIER.ColliderDesc.cuboid(halfW, halfH, halfL)
      .setTranslation(0, 0.1, 0)
      .setDensity(density)
      .setFriction(0.45)
      .setRestitution(0.08);
    physics.world.createCollider(colliderDesc, this.chassisBody);

    // 2. Load vehicle GLB and normalize orientation/dimensions
    const modelScene = assets.cloneModel(this.spec.modelName);
    resources.trackObject(modelScene);

    this.root.name = `Vehicle_${this.spec.id}`;
    this.chassisGroup.name = 'VehicleBody';
    this.root.add(this.chassisGroup);

    const wheelNodeNames = ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'] as const;
    const extractedWheelPositions: THREE.Vector3[] = [];

    if (this.spec.modelName === 'Vela_GT') {
      this.hasSeparateWheels = true;
      const bodyNode = modelScene.getObjectByName('Body');
      for (const wName of wheelNodeNames) {
        const wNode = modelScene.getObjectByName(wName);
        if (wNode) extractedWheelPositions.push(wNode.position.clone());
      }
      if (bodyNode) {
        bodyNode.position.set(0, -this.chassisCenterHeight, 0);
        this.chassisGroup.add(bodyNode);
      } else {
        modelScene.position.set(0, -this.chassisCenterHeight, 0);
        this.chassisGroup.add(modelScene);
      }
    } else {
      // Auto-normalize Road_Roller / Road_Roller_ARP35 so longest horizontal axis faces +Z and ground sits at Y = 0
      this.hasSeparateWheels = false;
      modelScene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(modelScene);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);

      // Rotate +90° around Y if X is longer than Z
      if (size.x > size.z) {
        modelScene.rotation.y = Math.PI / 2;
        modelScene.updateMatrixWorld(true);
        box.setFromObject(modelScene);
        box.getSize(size);
      }

      const targetLen = this.spec.targetLengthMeters ?? 4.5;
      const scale = targetLen / Math.max(0.1, size.z);
      modelScene.scale.multiplyScalar(scale);
      modelScene.updateMatrixWorld(true);

      box.setFromObject(modelScene);
      box.getCenter(center);
      modelScene.position.x -= center.x;
      modelScene.position.z -= center.z;
      modelScene.position.y -= box.min.y + this.chassisCenterHeight;
      this.chassisGroup.add(modelScene);
    }

    // Apply PBR clearcoat/material enhancements, trim overrides & extract Tail/LED emissives
    this.chassisGroup.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      obj.castShadow = true;
      obj.receiveShadow = true;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const upgraded = mats.map((mat) => {
        if (!(mat instanceof THREE.MeshStandardMaterial)) return mat;
        const mName = mat.name.toLowerCase();
        if (mName === 'paprika') {
          const phys = new THREE.MeshPhysicalMaterial({
            name: mat.name,
            color: this.spec.paintOverride ? new THREE.Color(this.spec.paintOverride) : mat.color.clone(),
            metalness: 0.52,
            roughness: 0.18,
            clearcoat: 1.0,
            clearcoatRoughness: 0.08,
            envMapIntensity: 1.65,
          });
          resources.trackMaterial(phys);
          return phys;
        }
        if (mName === 'gold') {
          if (this.spec.rimOverride) mat.color.set(this.spec.rimOverride);
          mat.metalness = 0.9;
          mat.roughness = 0.22;
          mat.envMapIntensity = 1.45;
        } else if (mName === 'glass') {
          const physGlass = new THREE.MeshPhysicalMaterial({
            name: mat.name,
            color: mat.color.clone(),
            roughness: 0.06,
            metalness: 0.15,
            clearcoat: 0.9,
            clearcoatRoughness: 0.05,
            envMapIntensity: 1.75,
          });
          resources.trackMaterial(physGlass);
          return physGlass;
        } else if (mName === 'tail') {
          mat.emissive = new THREE.Color(0xff1e24);
          mat.emissiveIntensity = 0.6;
          this.tailMaterials.push(mat);
        } else if (mName === 'led') {
          mat.emissive = new THREE.Color(0xfff4de);
          mat.emissiveIntensity = 0.6;
          this.ledMaterials.push(mat);
        } else {
          mat.envMapIntensity = 1.15;
        }
        return mat;
      });
      obj.material = Array.isArray(obj.material) ? upgraded : upgraded[0];
    });

    // 3. Configure Rapier DynamicRayCastVehicleController
    const fallbackHalfTrack = this.spec.trackWidth * 0.5;
    const fallbackHalfBase = this.spec.wheelbase * 0.5;
    const defaultWheelOffsets = [
      new THREE.Vector3(-fallbackHalfTrack, this.spec.wheelRadius, fallbackHalfBase),
      new THREE.Vector3(fallbackHalfTrack, this.spec.wheelRadius, fallbackHalfBase),
      new THREE.Vector3(-fallbackHalfTrack, this.spec.wheelRadius, -fallbackHalfBase),
      new THREE.Vector3(fallbackHalfTrack, this.spec.wheelRadius, -fallbackHalfBase),
    ];
    const wheelOrigins =
      extractedWheelPositions.length === 4 ? extractedWheelPositions : defaultWheelOffsets;

    this.controller = physics.world.createVehicleController(this.chassisBody);
    this.controller.indexUpAxis = 1;
    this.controller.setIndexForwardAxis = 2;

    const dirCs = { x: 0, y: -1, z: 0 };
    const axleCs = { x: -1, y: 0, z: 0 };

    for (let i = 0; i < 4; i++) {
      const wo = wheelOrigins[i];
      const connY = -this.chassisCenterHeight + wo.y + this.spec.suspensionRestLength;
      this.wheelLocalAnchors.push(new THREE.Vector3(wo.x, connY, wo.z));

      this.controller.addWheel(
        { x: wo.x, y: connY, z: wo.z },
        dirCs,
        axleCs,
        this.spec.suspensionRestLength,
        this.spec.wheelRadius,
      );
      this.controller.setWheelSuspensionStiffness(i, this.spec.suspensionStiffness);
      this.controller.setWheelSuspensionCompression(i, this.spec.suspensionCompression);
      this.controller.setWheelSuspensionRelaxation(i, this.spec.suspensionDamping);
      this.controller.setWheelMaxSuspensionTravel(i, 0.24);
      this.controller.setWheelMaxSuspensionForce(i, this.spec.massKg * 36);
      this.controller.setWheelFrictionSlip(i, i < 2 ? 2.75 : 2.45);
      this.controller.setWheelSideFrictionStiffness(i, i < 2 ? 1.48 : 1.32);
    }

    if (this.hasSeparateWheels) {
      for (let i = 0; i < 4; i++) {
        const wName = wheelNodeNames[i];
        const wNode = modelScene.getObjectByName(wName);
        const steerGroup = new THREE.Group();
        steerGroup.name = `${wName}_Pivot`;

        const spinGroup = new THREE.Group();
        if (wNode) {
          wNode.position.set(0, 0, 0);
          wNode.traverse((c) => {
            if (c instanceof THREE.Mesh) {
              c.castShadow = true;
              c.receiveShadow = true;
              const mats = Array.isArray(c.material) ? c.material : [c.material];
              for (const mat of mats) {
                if (
                  mat instanceof THREE.MeshStandardMaterial &&
                  mat.name.toLowerCase() === 'gold' &&
                  this.spec.rimOverride
                ) {
                  mat.color.set(this.spec.rimOverride);
                }
              }
            }
          });
          spinGroup.add(wNode);
        }

        steerGroup.add(spinGroup);
        this.root.add(steerGroup);
        this.wheelGroups.push(steerGroup);
        this.wheelSpinNodes.push(spinGroup);
      }
    }

    // Contact shadow plane under tyres/drums
    const shadowTex = ProceduralTextures.createContactShadowTexture(resources);
    const contactMat = resources.trackMaterial(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.86,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    );
    this.contactShadowMesh = new THREE.Mesh(
      resources.trackGeometry(
        new THREE.PlaneGeometry(this.spec.trackWidth * 1.45, (this.spec.targetLengthMeters ?? 4.5) * 1.1),
      ),
      contactMat,
    );
    this.contactShadowMesh.rotation.x = -Math.PI / 2;
    this.contactShadowMesh.position.set(0, -this.chassisCenterHeight + 0.03, 0);
    this.chassisGroup.add(this.contactShadowMesh);

    // Headlight SpotLights
    this.headlightSpotLeft = new THREE.SpotLight(0xfff1d6, 0, 82, Math.PI / 4.8, 0.45, 1.35);
    this.headlightSpotLeft.position.set(-0.68, -0.05, halfL);
    this.headlightSpotLeft.target.position.set(-0.35, -0.65, halfL + 26);

    this.headlightSpotRight = new THREE.SpotLight(0xfff1d6, 0, 82, Math.PI / 4.8, 0.45, 1.35);
    this.headlightSpotRight.position.set(0.68, -0.05, halfL);
    this.headlightSpotRight.target.position.set(0.35, -0.65, halfL + 26);

    this.chassisGroup.add(
      this.headlightSpotLeft,
      this.headlightSpotLeft.target,
      this.headlightSpotRight,
      this.headlightSpotRight.target,
    );

    const initPos = new THREE.Vector3(spawnPos.x, spawnPos.y + this.chassisCenterHeight, spawnPos.z);
    this.prevPos.copy(initPos);
    this.currPos.copy(initPos);
    this.prevQuat.copy(spawnQuat);
    this.currQuat.copy(spawnQuat);
    this.root.position.copy(initPos);
    this.root.quaternion.copy(spawnQuat);
  }

  setHeadlights(on: boolean): void {
    this.headlightsOn = on;
    for (const m of this.ledMaterials) {
      m.emissiveIntensity = on ? 3.5 : 0.65;
    }
    const power = on ? 72 : 0;
    this.headlightSpotLeft.intensity = power;
    this.headlightSpotRight.intensity = power;
  }

  toggleHeadlights(): boolean {
    this.setHeadlights(!this.headlightsOn);
    return this.headlightsOn;
  }

  stepPhysics(input: DrivingInput, fixedDt: number, surfaceGripMultiplier: number): void {
    const t = this.chassisBody.translation();
    const r = this.chassisBody.rotation();
    this.prevPos.set(t.x, t.y, t.z);
    this.prevQuat.set(r.x, r.y, r.z, r.w);

    const lv = this.chassisBody.linvel();
    this.tmpVel.set(lv.x, lv.y, lv.z);
    this.tmpForward.set(0, 0, 1).applyQuaternion(this.prevQuat).normalize();
    this.tmpRight.set(1, 0, 0).applyQuaternion(this.prevQuat).normalize();

    const forwardSpeedMps = this.tmpVel.dot(this.tmpForward);
    const lateralSpeedMps = this.tmpVel.dot(this.tmpRight);
    const totalSpeedMps = this.tmpVel.length();
    const speedKmh = totalSpeedMps * 3.6;

    const speedFactor = 1 / (1 + totalSpeedMps * 0.052);
    const targetSteer = input.steer * this.spec.maxSteerAngle * Math.max(0.3, speedFactor);
    const steerRate = Math.abs(targetSteer) > Math.abs(this.currentSteer) ? 8.8 : 11.5;
    this.currentSteer += (targetSteer - this.currentSteer) * (1 - Math.exp(-steerRate * fixedDt));

    this.controller.setWheelSteering(0, this.currentSteer);
    this.controller.setWheelSteering(1, this.currentSteer);

    this.transmission.update(forwardSpeedMps, this.engine.rpm, input.throttle, input.brake, fixedDt);
    this.engine.updateRpm(forwardSpeedMps, this.transmission.activeRatio, input.throttle, fixedDt);

    let driveForce = 0;
    let frontBrake = 0;
    let rearBrake = 0;
    let isBraking = false;

    const maxSpeedMps = this.spec.maxSpeedKmh / 3.6;
    const torqueMult = this.engine.getTorqueMultiplier(this.engine.rpm);

    if (this.transmission.currentGear === -1) {
      if (input.brake > 0.05 && forwardSpeedMps > -14) {
        driveForce = -this.spec.maxEngineForce * 0.52 * input.brake;
      }
      if (input.throttle > 0.05) {
        frontBrake = this.spec.maxBrakeForce * input.throttle;
        rearBrake = this.spec.maxBrakeForce * 0.72 * input.throttle;
        isBraking = true;
      }
    } else {
      if (input.throttle > 0.02 && forwardSpeedMps < maxSpeedMps) {
        const gearScale = Math.min(1.68, Math.abs(this.transmission.activeRatio) * 0.56);
        driveForce = this.spec.maxEngineForce * input.throttle * torqueMult * gearScale * 0.55;
      }
      if (input.brake > 0.05) {
        frontBrake = this.spec.maxBrakeForce * input.brake * 0.74;
        rearBrake = this.spec.maxBrakeForce * input.brake * 0.46;
        isBraking = true;
      }
    }

    if (input.handbrake) {
      frontBrake = Math.max(frontBrake, this.spec.maxBrakeForce * 0.42);
      rearBrake = Math.max(rearBrake, this.spec.maxBrakeForce * 0.96);
      isBraking = true;
    }

    const frontFrac = this.spec.awdSplitFront * 0.5;
    const rearFrac = (1 - this.spec.awdSplitFront) * 0.5;
    this.controller.setWheelEngineForce(0, driveForce * frontFrac);
    this.controller.setWheelEngineForce(1, driveForce * frontFrac);
    this.controller.setWheelEngineForce(2, driveForce * rearFrac);
    this.controller.setWheelEngineForce(3, driveForce * rearFrac);

    this.controller.setWheelBrake(0, frontBrake);
    this.controller.setWheelBrake(1, frontBrake);
    this.controller.setWheelBrake(2, rearBrake);
    this.controller.setWheelBrake(3, rearBrake);

    const longitudinalTraction = 1 - Math.min(0.25, Math.abs(input.throttle) * 0.14);
    const rearSideGrip = input.handbrake
      ? 0.44
      : 1.32 * longitudinalTraction * (Math.abs(lateralSpeedMps) > 3.2 ? this.spec.driftGripFactor : 1.0);

    this.controller.setWheelSideFrictionStiffness(0, 1.48 * surfaceGripMultiplier);
    this.controller.setWheelSideFrictionStiffness(1, 1.48 * surfaceGripMultiplier);
    this.controller.setWheelSideFrictionStiffness(2, rearSideGrip * surfaceGripMultiplier);
    this.controller.setWheelSideFrictionStiffness(3, rearSideGrip * surfaceGripMultiplier);

    this.controller.updateVehicle(fixedDt);

    if (totalSpeedMps > 0.2) {
      const dragMag = 0.44 * totalSpeedMps * totalSpeedMps + 16 * totalSpeedMps;
      this.tmpVec.copy(this.tmpVel).normalize().multiplyScalar(-dragMag * fixedDt);
      this.chassisBody.applyImpulse({ x: this.tmpVec.x, y: this.tmpVec.y, z: this.tmpVec.z }, true);

      const downforce = Math.min(4200, 1.3 * totalSpeedMps * totalSpeedMps) * fixedDt;
      this.chassisBody.applyImpulse({ x: 0, y: -downforce, z: 0 }, true);
    }

    let contacts = 0;
    for (let i = 0; i < 4; i++) {
      if (this.controller.wheelIsInContact(i)) contacts++;
    }
    this.wheelsInContact = contacts;

    const driftAngleRatio =
      totalSpeedMps > 4 ? Math.min(1, Math.abs(lateralSpeedMps) / Math.max(3, totalSpeedMps)) : 0;
    this.slipRatio = Math.max(driftAngleRatio, input.handbrake && speedKmh > 18 ? 0.85 : 0);
    this.isDrifting = contacts >= 2 && speedKmh > 25 && Math.abs(lateralSpeedMps) > 3.0;

    this.lastBraking = isBraking;
    this.lastThrottle = input.throttle;

    this.smokeTimer += fixedDt;
    if ((this.slipRatio > 0.28 || (input.handbrake && speedKmh > 20)) && this.smokeTimer > 0.035) {
      this.smokeTimer = 0;
      for (const idx of [2, 3]) {
        if (this.controller.wheelIsInContact(idx)) {
          const cp = this.controller.wheelContactPoint(idx);
          if (cp) {
            this.tmpVec.set(cp.x, cp.y, cp.z);
            this.effects.emitSmoke(this.tmpVec, this.slipRatio);
          }
        }
      }
    }

    const wheelAngVel = forwardSpeedMps / this.spec.wheelRadius;
    for (let i = 0; i < 4; i++) {
      this.wheelSpinAngles[i] = (this.wheelSpinAngles[i] + wheelAngVel * fixedDt) % (Math.PI * 2);
    }
  }

  captureLatestPhysicsTransform(): void {
    const t = this.chassisBody.translation();
    const r = this.chassisBody.rotation();
    this.currPos.set(t.x, t.y, t.z);
    this.currQuat.set(r.x, r.y, r.z, r.w);
  }

  updateRenderTransform(alpha: number, dt: number): void {
    this.root.position.lerpVectors(this.prevPos, this.currPos, alpha);
    this.tmpQuat.slerpQuaternions(this.prevQuat, this.currQuat, alpha);
    this.root.quaternion.copy(this.tmpQuat);

    if (this.hasSeparateWheels) {
      for (let i = 0; i < 4; i++) {
        const anchor = this.wheelLocalAnchors[i];
        const suspLen = this.controller.wheelSuspensionLength(i) ?? this.spec.suspensionRestLength;
        const wg = this.wheelGroups[i];
        wg.position.set(anchor.x, anchor.y - suspLen, anchor.z);

        const steer = i < 2 ? this.currentSteer : 0;
        this.tmpSteerQuat.setFromAxisAngle(this.axisY, steer);
        wg.quaternion.copy(this.tmpSteerQuat);

        this.tmpSpinQuat.setFromAxisAngle(this.axisX, this.wheelSpinAngles[i]);
        this.wheelSpinNodes[i].quaternion.copy(this.tmpSpinQuat);
      }
    }

    this.contactShadowMesh.visible = this.wheelsInContact > 0;
    const tailPower = this.lastBraking ? 4.2 : this.headlightsOn ? 1.35 : 0.6;
    for (const m of this.tailMaterials) {
      m.emissiveIntensity = tailPower;
    }

    this.effects.update(dt);
  }

  recoverTo(position: THREE.Vector3, tangent: THREE.Vector3): void {
    const upPos = position.clone().add(new THREE.Vector3(0, this.chassisCenterHeight + 0.35, 0));
    const dummy = new THREE.Object3D();
    dummy.position.copy(upPos);
    dummy.lookAt(upPos.clone().add(tangent));

    this.chassisBody.setTranslation({ x: upPos.x, y: upPos.y, z: upPos.z }, true);
    this.chassisBody.setRotation(
      { x: dummy.quaternion.x, y: dummy.quaternion.y, z: dummy.quaternion.z, w: dummy.quaternion.w },
      true,
    );
    this.chassisBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.chassisBody.setAngvel({ x: 0, y: 0, z: 0 }, true);

    this.prevPos.copy(upPos);
    this.currPos.copy(upPos);
    this.prevQuat.copy(dummy.quaternion);
    this.currQuat.copy(dummy.quaternion);
    this.transmission.reset();
    this.currentSteer = 0;
  }

  getTelemetry(): VehicleTelemetry {
    const lv = this.chassisBody.linvel();
    const speedMps = Math.hypot(lv.x, lv.y, lv.z);
    this.tmpForward.set(0, 0, 1).applyQuaternion(this.currQuat).normalize();
    const forwardSpeedMps = lv.x * this.tmpForward.x + lv.y * this.tmpForward.y + lv.z * this.tmpForward.z;

    return {
      speedKmh: speedMps * 3.6,
      forwardSpeedMps,
      rpm: this.engine.rpm,
      gear: this.transmission.displayGear,
      slipRatio: this.slipRatio,
      isDrifting: this.isDrifting,
      wheelsInContact: this.wheelsInContact,
      steeringAngle: this.currentSteer,
      throttle: this.lastThrottle,
      braking: this.lastBraking,
    };
  }

  dispose(): void {
    this.physics.world.removeVehicleController(this.controller);
    if (this.physics.world.bodies.contains(this.chassisBody.handle)) {
      this.physics.world.removeRigidBody(this.chassisBody);
    }
  }
}
