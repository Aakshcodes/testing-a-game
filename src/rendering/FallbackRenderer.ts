import * as THREE from 'three';
import { RoadGenerator } from '../environment/RoadGenerator';

/**
 * Lightweight 2D perspective fallback renderer used automatically if WebGL 2 fails to initialize.
 * Drives from the exact same RoadGenerator spline, Rapier physics, camera pose, and controls.
 */
export class FallbackRenderer {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private width = 1280;
  private height = 720;

  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpLeft = new THREE.Vector3();

  constructor(container: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'game-canvas';
    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('2D Canvas context unavailable.');
    }
    this.ctx = ctx;
    this.resize(window.innerWidth, window.innerHeight);
    container.appendChild(this.canvas);
  }

  resize(width: number, height: number): void {
    this.dpr = Math.min(1.5, window.devicePixelRatio || 1);
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
  }

  render(
    camera: THREE.PerspectiveCamera,
    road: RoadGenerator,
    carPos: THREE.Vector3,
    carQuat: THREE.Quaternion,
  ): void {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Golden-hour alpine sky + valley gradient
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h * 0.54);
    skyGrad.addColorStop(0, '#24558f');
    skyGrad.addColorStop(1, '#e6ad7c');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h * 0.54);

    const groundGrad = ctx.createLinearGradient(0, h * 0.52, 0, h);
    groundGrad.addColorStop(0, '#3f5a38');
    groundGrad.addColorStop(1, '#223120');
    ctx.fillStyle = groundGrad;
    ctx.fillRect(0, h * 0.52, w, h * 0.48);

    camera.updateMatrixWorld();
    const project = (worldPt: THREE.Vector3): { x: number; y: number; z: number } | null => {
      this.tmpVec.copy(worldPt).project(camera);
      if (this.tmpVec.z > 1 || this.tmpVec.z < -1) return null;
      return {
        x: (this.tmpVec.x * 0.5 + 0.5) * w,
        y: (-this.tmpVec.y * 0.5 + 0.5) * h,
        z: this.tmpVec.z,
      };
    };

    // Draw road segments near camera in perspective
    const halfW = road.roadWidth * 0.5;
    const n = road.samples.length;
    const segLimit = road.closedLoop ? n : n - 1;

    for (let i = 0; i < segLimit; i++) {
      const s0 = road.samples[i];
      const s1 = road.samples[(i + 1) % n];
      if (s0.position.distanceToSquared(camera.position) > 220 * 220) continue;

      this.tmpLeft.copy(s0.position).addScaledVector(s0.right, -halfW);
      this.tmpRight.copy(s0.position).addScaledVector(s0.right, halfW);
      const l0 = project(this.tmpLeft);
      const r0 = project(this.tmpRight);

      this.tmpLeft.copy(s1.position).addScaledVector(s1.right, -halfW);
      this.tmpRight.copy(s1.position).addScaledVector(s1.right, halfW);
      const l1 = project(this.tmpLeft);
      const r1 = project(this.tmpRight);

      if (!l0 || !r0 || !l1 || !r1) continue;
      ctx.beginPath();
      ctx.moveTo(l0.x, l0.y);
      ctx.lineTo(r0.x, r0.y);
      ctx.lineTo(r1.x, r1.y);
      ctx.lineTo(l1.x, l1.y);
      ctx.closePath();
      ctx.fillStyle = '#2d3138';
      ctx.fill();
    }

    // Draw stylized orange Vela GT silhouette in perspective
    const cProj = project(carPos);
    if (cProj) {
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(carQuat);
      const frontProj = project(carPos.clone().addScaledVector(fwd, 2.0));
      const dist = Math.max(3, carPos.distanceTo(camera.position));
      const size = Math.max(18, (240 * this.dpr) / dist);
      ctx.save();
      ctx.translate(cProj.x, cProj.y);
      ctx.fillStyle = '#d94816';
      ctx.fillRect(-size * 0.9, -size * 0.45, size * 1.8, size * 0.75);
      ctx.fillStyle = '#ff2a2a';
      ctx.fillRect(-size * 0.75, -size * 0.25, size * 0.35, size * 0.16);
      ctx.fillRect(size * 0.4, -size * 0.25, size * 0.35, size * 0.16);
      if (frontProj) {
        ctx.strokeStyle = 'rgba(245,196,31,0.45)';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(frontProj.x - cProj.x, frontProj.y - cProj.y);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  dispose(): void {
    this.canvas.remove();
  }
}
