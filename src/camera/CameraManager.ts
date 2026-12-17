import * as THREE from 'three';
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from 'three-mesh-bvh';
import { CameraModeId, GameSettings } from '../config/GameConfig';
import { VehicleTelemetry } from '../vehicle/Vehicle';

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

const CAMERA_MODES: CameraModeId[] = ['chase', 'wide', 'hood', 'offset'];

export const CAMERA_LABELS: Record<CameraModeId, string> = {
  chase: 'Chase',
  wide: 'Wide',
  hood: 'Hood',
  offset: 'Offset',
};

export class CameraManager {
  readonly camera: THREE.PerspectiveCamera;
  private mode: CameraModeId = 'chase';
  private smoothedPos = new THREE.Vector3();
  private smoothedLook = new THREE.Vector3();
  private initialized = false;
  private collisionShake = 0;
  private prevSpeedMps = 0;
  private accelOffset = 0;
  private occlusionTargets: THREE.Object3D[] = [];

  // Continuous intro swoop from Title rear 3/4 hero shot into Chase cam
  private swoopProgress = 0;
  private swoopStartPos = new THREE.Vector3();
  private swoopStartLook = new THREE.Vector3();

  private readonly raycaster = new THREE.Raycaster();
  private readonly tmpTargetPos = new THREE.Vector3();
  private readonly tmpDesiredPos = new THREE.Vector3();
  private readonly tmpLookTarget = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpFlatForward = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly _originScratch = new THREE.Vector3();
  private readonly _lookScratch = new THREE.Vector3();

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(52, aspect, 0.12, 1900);
    this.raycaster.firstHitOnly = true;
  }

  getMode(): CameraModeId {
    return this.mode;
  }

  setMode(mode: CameraModeId): void {
    this.mode = mode;
    if (mode === 'hood') {
      this.initialized = false;
    }
  }

  cycleMode(): CameraModeId {
    const idx = CAMERA_MODES.indexOf(this.mode);
    const next = CAMERA_MODES[(idx + 1) % CAMERA_MODES.length];
    this.setMode(next);
    return next;
  }

  setOcclusionTargets(targets: THREE.Object3D[]): void {
    this.occlusionTargets = targets;
    for (const obj of targets) {
      obj.traverse((child) => {
        if (child instanceof THREE.Mesh && child.geometry && !child.geometry.boundsTree) {
          child.geometry.computeBoundsTree();
        }
      });
    }
  }

  addCollisionImpulse(speedImpact: number): void {
    this.collisionShake = Math.min(0.8, this.collisionShake + speedImpact * 0.035);
  }

  /**
   * Low rear three-quarter hero shot framing orange Vela_GT, gold rims, louvers, and tail lamps
   * against golden-hour mountain peaks and open pass ahead.
   */
  updateTitleHero(vehicleRoot: THREE.Object3D, time: number): void {
    vehicleRoot.updateMatrixWorld();
    this.tmpForward.set(0, 0, 1).applyQuaternion(vehicleRoot.quaternion).normalize();
    this.tmpRight.set(1, 0, 0).applyQuaternion(vehicleRoot.quaternion).normalize();
    const isPortrait = this.camera.aspect < 1.0;

    // Gentle living camera drift (like STRADA title backdrop)
    const isHeavy = vehicleRoot.name.includes('roller');
    const drift = Math.sin(time * 0.35) * 0.32;
    const backDist = (isPortrait ? 5.2 : 4.25) + (isHeavy ? 1.5 : 0);
    const sideOffset = isPortrait ? -1.45 : -2.15;
    const height = (isPortrait ? 1.35 : 1.08) + (isHeavy ? 0.85 : 0);

    this.tmpDesiredPos
      .copy(vehicleRoot.position)
      .addScaledVector(this.tmpForward, -backDist)
      .addScaledVector(this.tmpRight, sideOffset + drift);
    this.tmpDesiredPos.y += height;

    // In portrait, push look target slightly lower so the car sits comfortably above the bottom CTA
    this.tmpLookTarget
      .copy(vehicleRoot.position)
      .addScaledVector(this.tmpForward, isPortrait ? 1.2 : 1.8)
      .addScaledVector(this.tmpRight, isPortrait ? -0.1 : -0.45);
    this.tmpLookTarget.y += isPortrait ? 0.35 : 0.65;

    this.camera.position.copy(this.tmpDesiredPos);
    this.camera.lookAt(this.tmpLookTarget);
    this.smoothedPos.copy(this.tmpDesiredPos);
    this.smoothedLook.copy(this.tmpLookTarget);

    const targetFov = isPortrait ? 54 : 46;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }
  }

  beginIntroSwoop(): void {
    this.swoopProgress = 0;
    this.swoopStartPos.copy(this.camera.position);
    this.swoopStartLook.copy(this.smoothedLook);
    this.initialized = false;
  }

  /**
   * Returns true once the continuous transition into Chase view has completed.
   */
  updateIntroSwoop(vehicleRoot: THREE.Object3D, dt: number, settings: GameSettings): boolean {
    const duration = settings.reducedMotion ? 0.35 : 0.95;
    this.swoopProgress = Math.min(1, this.swoopProgress + dt / duration);
    const ease = 1 - Math.pow(1 - this.swoopProgress, 3);

    this.computeDesiredPose(vehicleRoot, 0, 0, settings, dt);
    this.camera.position.lerpVectors(this.swoopStartPos, this.tmpDesiredPos, ease);
    this._lookScratch.lerpVectors(this.swoopStartLook, this.tmpLookTarget, ease);
    this.camera.lookAt(this._lookScratch);

    const chaseFov = this.camera.aspect < 1 ? 62 : 55;
    this.camera.fov = THREE.MathUtils.lerp(46, chaseFov, ease);
    this.camera.updateProjectionMatrix();

    if (this.swoopProgress >= 1) {
      this.smoothedPos.copy(this.tmpDesiredPos);
      this.smoothedLook.copy(this.tmpLookTarget);
      this.initialized = true;
      return true;
    }
    return false;
  }

  snapToVehicle(vehicleRoot: THREE.Object3D): void {
    this.initialized = false;
    this.update(
      vehicleRoot,
      {
        speedKmh: 0,
        forwardSpeedMps: 0,
        rpm: 900,
        gear: '1',
        slipRatio: 0,
        isDrifting: false,
        wheelsInContact: 4,
        steeringAngle: 0,
        throttle: 0,
        braking: false,
      },
      0.016,
      { reducedMotion: false } as GameSettings,
    );
  }

  update(
    vehicleRoot: THREE.Object3D,
    telemetry: VehicleTelemetry,
    dt: number,
    settings: GameSettings,
  ): void {
    const safeDt = Math.max(0.0001, Math.min(dt, 0.08));

    const speedMps = telemetry.forwardSpeedMps;
    const accel = (speedMps - this.prevSpeedMps) / safeDt;
    this.prevSpeedMps = speedMps;
    const targetSurge = settings.reducedMotion ? 0 : THREE.MathUtils.clamp(accel * 0.03, -0.35, 0.48);
    this.accelOffset += (targetSurge - this.accelOffset) * (1 - Math.exp(-6 * safeDt));

    // Speed-based FOV (limited & respectful of reducedMotion)
    const isPortrait = this.camera.aspect < 1.0;
    const baseFov = isPortrait ? 60 : this.mode === 'wide' ? 58 : 54;
    const fovGain = settings.reducedMotion ? 5 : 14;
    const targetFov = THREE.MathUtils.clamp(baseFov + (telemetry.speedKmh / 240) * fovGain, 50, 72);
    const fovAlpha = 1 - Math.exp(-6 * safeDt);
    if (Math.abs(this.camera.fov - targetFov) > 0.02) {
      this.camera.fov += (targetFov - this.camera.fov) * fovAlpha;
      this.camera.updateProjectionMatrix();
    }

    const { posSmoothing, lookSmoothing } = this.computeDesiredPose(
      vehicleRoot,
      telemetry.steeringAngle,
      telemetry.speedKmh,
      settings,
      safeDt,
    );

    if (this.mode === 'hood') {
      this.camera.position.copy(this.tmpDesiredPos);
      this.camera.lookAt(this.tmpLookTarget);
      this.smoothedPos.copy(this.tmpDesiredPos);
      this.smoothedLook.copy(this.tmpLookTarget);
      this.initialized = true;
    } else {
      this.resolveOcclusion(this.tmpTargetPos, this.tmpDesiredPos);

      if (!this.initialized) {
        this.smoothedPos.copy(this.tmpDesiredPos);
        this.smoothedLook.copy(this.tmpLookTarget);
        this.initialized = true;
      } else {
        const posAlpha = 1 - Math.exp(-posSmoothing * safeDt);
        const lookAlpha = 1 - Math.exp(-lookSmoothing * safeDt);
        this.smoothedPos.lerp(this.tmpDesiredPos, posAlpha);
        this.smoothedLook.lerp(this.tmpLookTarget, lookAlpha);
      }

      this.camera.position.copy(this.smoothedPos);
      this.camera.lookAt(this.smoothedLook);
    }

    if (this.collisionShake > 0.002) {
      if (!settings.reducedMotion) {
        const amt = this.collisionShake * 0.22;
        this.camera.position.x += (Math.random() - 0.5) * amt;
        this.camera.position.y += (Math.random() - 0.5) * amt;
      }
      this.collisionShake *= Math.exp(-9 * safeDt);
    } else {
      this.collisionShake = 0;
    }
  }

  private computeDesiredPose(
    vehicleRoot: THREE.Object3D,
    steeringAngle: number,
    speedKmh: number,
    settings: GameSettings,
    _dt: number,
  ): { posSmoothing: number; lookSmoothing: number } {
    vehicleRoot.updateMatrixWorld();
    this.tmpForward.set(0, 0, 1).applyQuaternion(vehicleRoot.quaternion).normalize();
    this.tmpRight.set(1, 0, 0).applyQuaternion(vehicleRoot.quaternion).normalize();
    this.tmpUp.set(0, 1, 0).applyQuaternion(vehicleRoot.quaternion).normalize();
    this.tmpTargetPos.copy(vehicleRoot.position);

    const isPortrait = this.camera.aspect < 1.0;
    // Shorten look-ahead in portrait so the car stays reliably framed
    const lookAheadScale = settings.reducedMotion ? 0 : isPortrait ? 1.8 : 4.2;
    const turnLookAhead = steeringAngle * lookAheadScale * Math.min(1, speedKmh / 45);

    if (this.mode === 'hood') {
      this.tmpDesiredPos
        .copy(this.tmpTargetPos)
        .addScaledVector(this.tmpUp, 0.72)
        .addScaledVector(this.tmpForward, 0.92);
      this.tmpLookTarget
        .copy(this.tmpDesiredPos)
        .addScaledVector(this.tmpForward, 22)
        .addScaledVector(this.tmpRight, turnLookAhead * 0.45)
        .addScaledVector(this.tmpUp, -0.35);
      return { posSmoothing: 25, lookSmoothing: 25 };
    }

    const flatFwd = this.tmpFlatForward.copy(this.tmpForward);
    flatFwd.y = THREE.MathUtils.clamp(flatFwd.y, -0.32, 0.32);
    flatFwd.normalize();

    let backDist = isPortrait ? 6.8 : 5.8;
    let heightOffset = isPortrait ? 2.45 : 2.1;
    let sideOffset = 0;
    let posSmoothing = 9.5;
    let lookSmoothing = 14.0;

    if (this.mode === 'wide') {
      backDist = isPortrait ? 8.6 : 7.6;
      heightOffset = isPortrait ? 3.1 : 2.65;
      posSmoothing = 7.5;
      lookSmoothing = 11.5;
    } else if (this.mode === 'offset') {
      backDist = isPortrait ? 6.4 : 5.4;
      heightOffset = isPortrait ? 2.1 : 1.75;
      sideOffset = isPortrait ? -1.1 : -1.55;
      posSmoothing = 8.5;
      lookSmoothing = 12.5;
    }

    this.tmpDesiredPos
      .copy(this.tmpTargetPos)
      .addScaledVector(flatFwd, -(backDist + this.accelOffset))
      .addScaledVector(this.tmpRight, sideOffset);
    this.tmpDesiredPos.y += heightOffset;

    // Compose car in lower-middle leaving the road ahead clearly readable
    this.tmpLookTarget
      .copy(this.tmpTargetPos)
      .addScaledVector(this.tmpForward, isPortrait ? 6.5 : 8.5)
      .addScaledVector(this.tmpRight, turnLookAhead);
    this.tmpLookTarget.y += isPortrait ? 0.65 : 0.85;

    return { posSmoothing, lookSmoothing };
  }

  private resolveOcclusion(carCenter: THREE.Vector3, desiredCamPos: THREE.Vector3): void {
    if (this.occlusionTargets.length === 0) return;

    const origin = this._originScratch.set(carCenter.x, carCenter.y + 0.9, carCenter.z);
    this.tmpDir.subVectors(desiredCamPos, origin);
    const dist = this.tmpDir.length();
    if (dist < 0.2) return;
    this.tmpDir.divideScalar(dist);

    this.raycaster.set(origin, this.tmpDir);
    this.raycaster.near = 0.4;
    this.raycaster.far = dist;

    const hits = this.raycaster.intersectObjects(this.occlusionTargets, true);
    if (hits.length > 0) {
      const hitDist = Math.max(1.4, hits[0].distance - 0.45);
      desiredCamPos.copy(origin).addScaledVector(this.tmpDir, hitDist);
    }
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
