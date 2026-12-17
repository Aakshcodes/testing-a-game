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

const TWO_PI = Math.PI * 2;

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
  private wheelSteerAngles = [0, 0, 0, 0];
  private prevWheelSpinAngles = [0, 0, 0, 0];
  private currWheelSpinAngles = [0, 0, 0, 0];
  private wheelAngVelocities = [0, 0, 0, 0];
  private hasSeparateWheels = false;
  private steeringWheelNode: THREE.Object3D | null = null;

  private prevPos = new THREE.Vector3();
  private prevQuat = new THREE.Quaternion();
  private currPos = new THREE.Vector3();
  private currQuat = new THREE.Quaternion();

  private prevSteer = 0;
  private currentSteer = 0;
  private rearGripCurrent = 1.32;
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
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpVel = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpSteerQuat = new THREE.Quaternion();
  private readonly tmpSpinQuat = new THREE.Quaternion();
  private readonly tmpRecoverDummy = new THREE.Object3D();
  private readonly tmpRecoverLook = new THREE.Vector3();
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
    this.chassisCenterHeight =
      this.spec.modelName === 'Vela_GT'
        ? 0.48
        : this.spec.modelName === 'Mercedes_C63_DTM'
          ? 0.44
          : 0.62;

    // 1. Dynamic chassis RigidBody
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(spawnPos.x, spawnPos.y + this.chassisCenterHeight, spawnPos.z)
      .setRotation({ x: spawnQuat.x, y: spawnQuat.y, z: spawnQuat.z, w: spawnQuat.w })
      .setLinearDamping(0.04)
      .setAngularDamping(0.36)
      .setCanSleep(false)
      .setCcdEnabled(true);

    this.chassisBody = physics.world.createRigidBody(bodyDesc);

    const halfW = this.spec.trackWidth * 0.5;
    const halfH =
      this.spec.modelName === 'Vela_GT' || this.spec.modelName === 'Mercedes_C63_DTM' ? 0.25 : 0.42;
    const halfL = (this.spec.targetLengthMeters ?? 4.24) * 0.47;
    const volume = halfW * 2 * (halfH * 2) * (halfL * 2);
    const density = this.spec.massKg / volume;

    const colliderDesc = RAPIER.ColliderDesc.cuboid(halfW, halfH, halfL)
      .setTranslation(0, 0.12, 0)
      .setDensity(density)
      .setFriction(0.42)
      .setRestitution(0.06);
    physics.world.createCollider(colliderDesc, this.chassisBody);

    // 2. Load vehicle GLB and configure body + independent wheel pivots
    const modelScene = assets.cloneModel(this.spec.modelName);
    resources.trackObject(modelScene);

    this.root.name = `Vehicle_${this.spec.id}`;
    this.chassisGroup.name = 'VehicleBody';
    this.root.add(this.chassisGroup);

    const extractedWheelPositions: THREE.Vector3[] = [];

    if (this.spec.modelName === 'Vela_GT') {
      this.hasSeparateWheels = true;
      const wheelNodeNames = ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'] as const;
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
      this.setupVelaWheels(modelScene, wheelNodeNames);
    } else if (this.spec.modelName === 'Mercedes_C63_DTM') {
      this.hasSeparateWheels = true;
      this.setupMercedesRig(modelScene, resources, extractedWheelPositions);
    } else {
      // Auto-normalize Road_Roller / Road_Roller_ARP35 so longest horizontal axis faces +Z and ground sits at Y = 0
      this.hasSeparateWheels = false;
      modelScene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(modelScene);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);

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
    this.enhanceMaterials(resources);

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
      this.controller.setWheelMaxSuspensionForce(i, this.spec.massKg * 38);
      this.controller.setWheelFrictionSlip(i, i < 2 ? 2.85 : 2.55);
      this.controller.setWheelSideFrictionStiffness(i, i < 2 ? 1.52 : 1.35);
    }

    // Contact shadow plane under tyres/chassis (tightened to wheelbase & offset to avoid z-fighting on crests)
    const shadowTex = ProceduralTextures.createContactShadowTexture(resources);
    const contactMat = resources.trackMaterial(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.78,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    this.contactShadowMesh = new THREE.Mesh(
      resources.trackGeometry(
        new THREE.PlaneGeometry(this.spec.trackWidth * 1.24, this.spec.wheelbase * 1.32),
      ),
      contactMat,
    );
    this.contactShadowMesh.rotation.x = -Math.PI / 2;
    this.contactShadowMesh.position.set(0, -this.chassisCenterHeight + 0.04, 0);
    this.chassisGroup.add(this.contactShadowMesh);

    // Headlight SpotLights
    this.headlightSpotLeft = new THREE.SpotLight(0xfff1d6, 0, 86, Math.PI / 4.8, 0.45, 1.35);
    this.headlightSpotLeft.position.set(-0.68, -0.04, halfL);
    this.headlightSpotLeft.target.position.set(-0.35, -0.65, halfL + 28);

    this.headlightSpotRight = new THREE.SpotLight(0xfff1d6, 0, 86, Math.PI / 4.8, 0.45, 1.35);
    this.headlightSpotRight.position.set(0.68, -0.04, halfL);
    this.headlightSpotRight.target.position.set(0.35, -0.65, halfL + 28);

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

  private setupVelaWheels(
    modelScene: THREE.Group,
    wheelNodeNames: readonly ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'],
  ): void {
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

  private setupMercedesRig(
    modelScene: THREE.Group,
    resources: ResourceManager,
    outWheelOrigins: THREE.Vector3[],
  ): void {
    modelScene.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(modelScene);
    const rawSize = new THREE.Vector3();
    rawBox.getSize(rawSize);

    const targetLen = this.spec.targetLengthMeters ?? 4.85;
    const scale = targetLen / Math.max(0.001, rawSize.z);
    modelScene.scale.multiplyScalar(scale);
    modelScene.updateMatrixWorld(true);

    const normBox = new THREE.Box3().setFromObject(modelScene);
    const normCenter = new THREE.Vector3();
    normBox.getCenter(normCenter);
    modelScene.position.set(-normCenter.x, -normBox.min.y, -normCenter.z);
    modelScene.updateMatrixWorld(true);

    // Slot order: 0 = front-negX, 1 = front-posX, 2 = rear-negX, 3 = rear-posX
    const wheelSlotMeshes: THREE.Mesh[][] = [[], [], [], []];
    const caliperSlotMeshes: THREE.Mesh[][] = [[], [], [], []];
    const steeringMeshes: THREE.Mesh[] = [];
    const meshBox = new THREE.Box3();
    const meshCenter = new THREE.Vector3();

    modelScene.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const pName = `${obj.parent?.name ?? ''} ${obj.name}`;

      if (/STEERING_WHEEL/i.test(pName)) {
        steeringMeshes.push(obj);
        return;
      }

      const isWheelPart = /LOD_A_(WHEEL|TYRE|ROTOR)/i.test(pName);
      const isCaliper = /BRAKE_CALIPER/i.test(pName);
      if (!isWheelPart && !isCaliper) return;

      meshBox.setFromObject(obj);
      meshBox.getCenter(meshCenter);
      const isFront = meshCenter.z > 0;
      const isPosX = meshCenter.x >= 0;
      const slot = (isFront ? 0 : 2) + (isPosX ? 1 : 0);

      if (isWheelPart) wheelSlotMeshes[slot].push(obj);
      else caliperSlotMeshes[slot].push(obj);
    });

    const bakeAndCenterMesh = (mesh: THREE.Mesh, pivot: THREE.Vector3): THREE.Mesh => {
      const geo = mesh.geometry.clone();
      geo.applyMatrix4(mesh.matrixWorld);
      geo.translate(-pivot.x, -pivot.y, -pivot.z);
      resources.trackGeometry(geo);
      const baked = new THREE.Mesh(geo, mesh.material);
      baked.name = mesh.name;
      baked.castShadow = true;
      baked.receiveShadow = true;
      mesh.visible = false;
      return baked;
    };

    for (let i = 0; i < 4; i++) {
      const slotBox = new THREE.Box3();
      for (const m of wheelSlotMeshes[i]) {
        meshBox.setFromObject(m);
        slotBox.union(meshBox);
      }
      const hubCenter = new THREE.Vector3();
      slotBox.getCenter(hubCenter);
      const radius = Math.max(0.28, (slotBox.max.y - slotBox.min.y) * 0.5);
      outWheelOrigins.push(new THREE.Vector3(hubCenter.x, radius, hubCenter.z));

      const steerGroup = new THREE.Group();
      steerGroup.name = `Mercedes_Wheel_${i}_Pivot`;
      const spinGroup = new THREE.Group();
      spinGroup.name = `Mercedes_Wheel_${i}_Spin`;

      for (const m of wheelSlotMeshes[i]) {
        spinGroup.add(bakeAndCenterMesh(m, hubCenter));
      }
      for (const c of caliperSlotMeshes[i]) {
        // Front calipers steer with hub; none spin with rotor
        steerGroup.add(bakeAndCenterMesh(c, hubCenter));
      }

      steerGroup.add(spinGroup);
      this.root.add(steerGroup);
      this.wheelGroups.push(steerGroup);
      this.wheelSpinNodes.push(spinGroup);
    }

    // Pivot interior steering wheel around its column center
    if (steeringMeshes.length > 0) {
      const swBox = new THREE.Box3();
      for (const m of steeringMeshes) {
        meshBox.setFromObject(m);
        swBox.union(meshBox);
      }
      const swCenter = new THREE.Vector3();
      swBox.getCenter(swCenter);

      const swMount = new THREE.Group();
      swMount.position.set(swCenter.x, swCenter.y - this.chassisCenterHeight, swCenter.z);
      swMount.rotation.x = -0.22;

      const swSpin = new THREE.Group();
      for (const m of steeringMeshes) {
        const geo = m.geometry.clone();
        geo.applyMatrix4(m.matrixWorld);
        geo.translate(-swCenter.x, -swCenter.y, -swCenter.z);
        geo.rotateX(0.22);
        resources.trackGeometry(geo);
        const baked = new THREE.Mesh(geo, m.material);
        baked.castShadow = true;
        swSpin.add(baked);
        m.visible = false;
      }
      swMount.add(swSpin);
      this.chassisGroup.add(swMount);
      this.steeringWheelNode = swSpin;
    }

    modelScene.position.y -= this.chassisCenterHeight;
    this.chassisGroup.add(modelScene);
  }

  private enhanceMaterials(resources: ResourceManager): void {
    const applyOnObject = (rootObj: THREE.Object3D) => {
      rootObj.traverse((obj) => {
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
          if (mName === 'amgvehicle_exterior_mm_ext1') {
            const physExt = new THREE.MeshPhysicalMaterial({
              name: mat.name,
              map: mat.map,
              normalMap: mat.normalMap,
              roughnessMap: mat.roughnessMap,
              metalnessMap: mat.metalnessMap,
              color: mat.color.clone(),
              metalness: 0.42,
              roughness: 0.22,
              clearcoat: 0.92,
              clearcoatRoughness: 0.09,
              envMapIntensity: 1.55,
            });
            resources.trackMaterial(physExt);
            return physExt;
          }
          if (mName === 'gold') {
            if (this.spec.rimOverride) mat.color.set(this.spec.rimOverride);
            mat.metalness = 0.9;
            mat.roughness = 0.22;
            mat.envMapIntensity = 1.45;
          } else if (mName === 'glass' || mName === 'amgvehicle_exterior_mm_windows1' || mName === 'light_glass') {
            const physGlass = new THREE.MeshPhysicalMaterial({
              name: mat.name,
              color: mat.color.clone(),
              roughness: 0.06,
              metalness: 0.18,
              clearcoat: 0.9,
              clearcoatRoughness: 0.05,
              transparent: mat.transparent,
              opacity: mat.opacity,
              envMapIntensity: 1.75,
            });
            resources.trackMaterial(physGlass);
            return physGlass;
          } else if (mName === 'tail' || mName === 'brek_emiss' || mName === 'red_glass') {
            mat.emissive = new THREE.Color(0xff1e24);
            mat.emissiveIntensity = mName === 'red_glass' ? 0.35 : 0.65;
            this.tailMaterials.push(mat);
          } else if (mName === 'led' || mName === 'emiss') {
            mat.emissive = new THREE.Color(0xfff4de);
            mat.emissiveIntensity = 0.65;
            this.ledMaterials.push(mat);
          } else {
            mat.envMapIntensity = 1.18;
          }
          return mat;
        });
        obj.material = Array.isArray(obj.material) ? upgraded : upgraded[0];
      });
    };

    applyOnObject(this.chassisGroup);
    for (const wg of this.wheelGroups) {
      applyOnObject(wg);
    }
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
    this.prevSteer = this.currentSteer;

    const lv = this.chassisBody.linvel();
    this.tmpVel.set(lv.x, lv.y, lv.z);
    this.tmpForward.set(0, 0, 1).applyQuaternion(this.prevQuat).normalize();
    this.tmpRight.set(1, 0, 0).applyQuaternion(this.prevQuat).normalize();
    this.tmpUp.set(0, 1, 0).applyQuaternion(this.prevQuat).normalize();

    const forwardSpeedMps = this.tmpVel.dot(this.tmpForward);
    const lateralSpeedMps = this.tmpVel.dot(this.tmpRight);
    const totalSpeedMps = this.tmpVel.length();
    const speedKmh = totalSpeedMps * 3.6;

    const speedFactor = 1 / (1 + totalSpeedMps * 0.05);
    const targetSteer = input.steer * this.spec.maxSteerAngle * Math.max(0.32, speedFactor);
    const steerRate = Math.abs(targetSteer) > Math.abs(this.currentSteer) ? 9.0 : 12.0;
    this.currentSteer += (targetSteer - this.currentSteer) * (1 - Math.exp(-steerRate * fixedDt));

    // Ackermann steering geometry: inner front wheel turns ~8% sharper than outer wheel
    for (let i = 0; i < 2; i++) {
      const ax = this.wheelLocalAnchors[i]?.x ?? (i === 0 ? -0.8 : 0.8);
      const isInner = (this.currentSteer > 0 && ax > 0) || (this.currentSteer < 0 && ax < 0);
      const ackermannFactor = Math.abs(this.currentSteer) > 0.02 ? (isInner ? 1.07 : 0.94) : 1.0;
      const wheelSteer = this.currentSteer * ackermannFactor;
      this.wheelSteerAngles[i] = wheelSteer;
      this.controller.setWheelSteering(i, wheelSteer);
    }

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
        frontBrake = this.spec.maxBrakeForce * input.brake * 0.76;
        rearBrake = this.spec.maxBrakeForce * input.brake * 0.48;
        isBraking = true;
      }
    }

    if (input.handbrake) {
      frontBrake = Math.max(frontBrake, this.spec.maxBrakeForce * 0.4);
      rearBrake = Math.max(rearBrake, this.spec.maxBrakeForce * 0.98);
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

    // Smooth rear lateral grip transition to prevent snap-oversteer discontinuity
    const longitudinalTraction = 1 - Math.min(0.24, Math.abs(input.throttle) * 0.14);
    const targetRearGrip = input.handbrake
      ? 0.48
      : 1.35 * longitudinalTraction * (Math.abs(lateralSpeedMps) > 3.2 ? this.spec.driftGripFactor : 1.0);
    this.rearGripCurrent += (targetRearGrip - this.rearGripCurrent) * (1 - Math.exp(-14 * fixedDt));

    this.controller.setWheelSideFrictionStiffness(0, 1.52 * surfaceGripMultiplier);
    this.controller.setWheelSideFrictionStiffness(1, 1.52 * surfaceGripMultiplier);
    this.controller.setWheelSideFrictionStiffness(2, this.rearGripCurrent * surfaceGripMultiplier);
    this.controller.setWheelSideFrictionStiffness(3, this.rearGripCurrent * surfaceGripMultiplier);

    this.controller.updateVehicle(fixedDt);

    // Anti-roll stabilization torque across front/rear axles to keep high-speed turns planted
    const s0 = this.controller.wheelSuspensionLength(0) ?? this.spec.suspensionRestLength;
    const s1 = this.controller.wheelSuspensionLength(1) ?? this.spec.suspensionRestLength;
    const s2 = this.controller.wheelSuspensionLength(2) ?? this.spec.suspensionRestLength;
    const s3 = this.controller.wheelSuspensionLength(3) ?? this.spec.suspensionRestLength;
    const x0 = this.wheelLocalAnchors[0]?.x ?? -0.8;
    const x1 = this.wheelLocalAnchors[1]?.x ?? 0.8;
    const signLeft = x0 < x1 ? 1 : -1;
    const rollDiff = ((s0 - s1) + (s2 - s3)) * signLeft;
    if (Math.abs(rollDiff) > 0.002) {
      const antiRollTorque = THREE.MathUtils.clamp(rollDiff * this.spec.massKg * 2.1, -1800, 1800) * fixedDt;
      this.chassisBody.applyTorqueImpulse(
        {
          x: this.tmpForward.x * antiRollTorque,
          y: this.tmpForward.y * antiRollTorque,
          z: this.tmpForward.z * antiRollTorque,
        },
        true,
      );
    }

    if (totalSpeedMps > 0.2) {
      const dragMag = 0.42 * totalSpeedMps * totalSpeedMps + 15 * totalSpeedMps;
      this.tmpVec.copy(this.tmpVel).normalize().multiplyScalar(-dragMag * fixedDt);
      this.chassisBody.applyImpulse({ x: this.tmpVec.x, y: this.tmpVec.y, z: this.tmpVec.z }, true);

      const downforce = Math.min(4800, 1.45 * totalSpeedMps * totalSpeedMps) * fixedDt;
      this.chassisBody.applyImpulse(
        { x: -this.tmpUp.x * downforce, y: -this.tmpUp.y * downforce, z: -this.tmpUp.z * downforce },
        true,
      );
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

    // Realistic per-wheel spin velocity: handbrake rear lock, brake-lock slip, launch wheelspin & airborne coast
    const baseAngVel = forwardSpeedMps / this.spec.wheelRadius;
    for (let i = 0; i < 4; i++) {
      this.prevWheelSpinAngles[i] = this.currWheelSpinAngles[i];
      const inContact = this.controller.wheelIsInContact(i);
      const isRear = i >= 2;
      const isDriven = (i < 2 && this.spec.awdSplitFront > 0.15) || (isRear && this.spec.awdSplitFront < 0.85);

      let targetAngVel = baseAngVel;
      if (input.handbrake && isRear) {
        targetAngVel = 0;
      } else if (isBraking && input.brake > 0.6 && inContact && Math.abs(forwardSpeedMps) > 2.5) {
        const lockFactor = Math.min(0.85, (input.brake - 0.55) * 1.6);
        targetAngVel = baseAngVel * (1 - lockFactor);
      } else if (isDriven && input.throttle > 0.55 && Math.abs(forwardSpeedMps) < 16 && this.transmission.currentGear >= 1) {
        targetAngVel = baseAngVel + input.throttle * 11.5;
      } else if (!inContact) {
        targetAngVel = isDriven && input.throttle > 0.1
          ? this.wheelAngVelocities[i] + input.throttle * 18 * fixedDt
          : this.wheelAngVelocities[i] * 0.99;
      }

      const blend = 1 - Math.exp(-28 * fixedDt);
      this.wheelAngVelocities[i] += (targetAngVel - this.wheelAngVelocities[i]) * blend;
      this.currWheelSpinAngles[i] += this.wheelAngVelocities[i] * fixedDt;

      // Wrap both prev and curr together so alpha lerp never jumps 360 degrees
      if (this.currWheelSpinAngles[i] > TWO_PI) {
        this.prevWheelSpinAngles[i] -= TWO_PI;
        this.currWheelSpinAngles[i] -= TWO_PI;
      } else if (this.currWheelSpinAngles[i] < -TWO_PI) {
        this.prevWheelSpinAngles[i] += TWO_PI;
        this.currWheelSpinAngles[i] += TWO_PI;
      }
    }
  }

  captureLatestPhysicsTransform(): void {
    const t = this.chassisBody.translation();
    const r = this.chassisBody.rotation();
    this.currPos.set(t.x, t.y, t.z);
    this.currQuat.set(r.x, r.y, r.z, r.w);
  }

  updateRenderTransform(alpha: number, dt: number, cameraPos?: THREE.Vector3): void {
    this.root.position.lerpVectors(this.prevPos, this.currPos, alpha);
    this.tmpQuat.slerpQuaternions(this.prevQuat, this.currQuat, alpha);
    this.root.quaternion.copy(this.tmpQuat);

    const interpSteer = THREE.MathUtils.lerp(this.prevSteer, this.currentSteer, alpha);

    if (this.hasSeparateWheels) {
      for (let i = 0; i < 4; i++) {
        const anchor = this.wheelLocalAnchors[i];
        const suspLen = this.controller.wheelSuspensionLength(i) ?? this.spec.suspensionRestLength;
        const wg = this.wheelGroups[i];
        wg.position.set(anchor.x, anchor.y - suspLen, anchor.z);

        const steer = i < 2 ? this.wheelSteerAngles[i] : 0;
        this.tmpSteerQuat.setFromAxisAngle(this.axisY, steer);
        wg.quaternion.copy(this.tmpSteerQuat);

        const spinAngle = THREE.MathUtils.lerp(
          this.prevWheelSpinAngles[i],
          this.currWheelSpinAngles[i],
          alpha,
        );
        this.tmpSpinQuat.setFromAxisAngle(this.axisX, spinAngle);
        this.wheelSpinNodes[i].quaternion.copy(this.tmpSpinQuat);
      }
    }

    if (this.steeringWheelNode) {
      this.steeringWheelNode.rotation.z = -interpSteer * 2.1;
    }

    this.contactShadowMesh.visible = this.wheelsInContact > 0;
    const tailPower = this.lastBraking ? 4.4 : this.headlightsOn ? 1.45 : 0.6;
    for (const m of this.tailMaterials) {
      m.emissiveIntensity = tailPower;
    }

    this.effects.update(dt, cameraPos ?? this.root.position);
  }

  recoverTo(position: THREE.Vector3, tangent: THREE.Vector3): void {
    this.tmpVec.copy(position);
    this.tmpVec.y += this.chassisCenterHeight + 0.35;
    this.tmpRecoverDummy.position.copy(this.tmpVec);
    this.tmpRecoverLook.copy(this.tmpVec).add(tangent);
    this.tmpRecoverDummy.lookAt(this.tmpRecoverLook);

    this.chassisBody.setTranslation({ x: this.tmpVec.x, y: this.tmpVec.y, z: this.tmpVec.z }, true);
    this.chassisBody.setRotation(
      {
        x: this.tmpRecoverDummy.quaternion.x,
        y: this.tmpRecoverDummy.quaternion.y,
        z: this.tmpRecoverDummy.quaternion.z,
        w: this.tmpRecoverDummy.quaternion.w,
      },
      true,
    );
    this.chassisBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.chassisBody.setAngvel({ x: 0, y: 0, z: 0 }, true);

    this.prevPos.copy(this.tmpVec);
    this.currPos.copy(this.tmpVec);
    this.prevQuat.copy(this.tmpRecoverDummy.quaternion);
    this.currQuat.copy(this.tmpRecoverDummy.quaternion);
    this.transmission.reset();
    this.prevSteer = 0;
    this.currentSteer = 0;
    this.wheelAngVelocities.fill(0);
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
