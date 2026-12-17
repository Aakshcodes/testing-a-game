import * as THREE from 'three';
import { CAMERA_LABELS } from '../camera/CameraManager';
import { CameraModeId } from '../config/GameConfig';
import { EventBus } from '../core/EventBus';
import { InputManager } from '../core/InputManager';
import { RoadGenerator } from '../environment/RoadGenerator';
import { RaceHUDState, RaceManager } from '../gameplay/RaceManager';
import { VehicleTelemetry } from '../vehicle/Vehicle';

export class HUD {
  readonly root: HTMLDivElement;
  private minimapWrap: HTMLDivElement;
  private minimapCanvas: HTMLCanvasElement;
  private minimapCtx: CanvasRenderingContext2D;

  private speedValEl: HTMLElement;
  private gearEl: HTMLElement;
  private rpmFillEl: HTMLElement;
  private rpmTextEl: HTMLElement;
  private camBadgeEl: HTMLElement;

  private raceStat1Label: HTMLElement;
  private raceStat1Val: HTMLElement;
  private raceStat2Label: HTMLElement;
  private raceStat2Val: HTMLElement;
  private raceStat3Label: HTMLElement;
  private raceStat3Val: HTMLElement;

  private toastEl: HTMLElement;
  private controlsHintEl: HTMLElement;
  private hintFadeTimeout: number | null = null;
  private toastTimeout: number | null = null;
  private touchRoot: HTMLDivElement;
  private mapBounds = { minX: -300, maxX: 300, minZ: -300, maxZ: 300 };

  constructor(container: HTMLElement, bus: EventBus, input: InputManager) {
    this.root = document.createElement('div');
    this.root.className = 'hud-root hidden';
    this.root.innerHTML = `
      <div class="hud-top">
        <div class="hud-minimap-wrap">
          <canvas class="hud-minimap-canvas" width="144" height="144"></canvas>
        </div>
        <div class="hud-race-panel">
          <div class="hud-stat">
            <span class="hud-stat-label" data-s1-label>PROGRESS</span>
            <span class="hud-stat-value" data-s1-val>0/4</span>
          </div>
          <div class="hud-stat">
            <span class="hud-stat-label" data-s2-label>TIME</span>
            <span class="hud-stat-value" data-s2-val>00:00.00</span>
          </div>
          <div class="hud-stat">
            <span class="hud-stat-label" data-s3-label>BEST</span>
            <span class="hud-stat-value accent" data-s3-val>--:--.--</span>
          </div>
        </div>
        <div class="hud-top-actions">
          <button class="hud-pill-btn" data-btn-cam>CAM [C]</button>
          <button class="hud-pill-btn" data-btn-recover>RESET [R]</button>
          <button class="hud-pill-btn" data-btn-pause>PAUSE</button>
        </div>
      </div>

      <div class="hud-center-toast" data-toast></div>

      <div class="hud-bottom">
        <div class="hud-controls-hint">
          <span><b>W/↑</b> Gas</span>
          <span><b>S/↓</b> Brake/Rev</span>
          <span><b>A/D</b> Steer</span>
          <span><b>SPACE</b> Brake/Drift</span>
          <span><b>C</b> Cam</span>
          <span><b>R</b> Reset</span>
          <span><b>ESC</b> Pause</span>
        </div>
        <div class="hud-cluster">
          <div class="hud-speed-row">
            <div>
              <span class="hud-speed-val" data-speed>0</span>
              <span class="hud-speed-unit">KM/H</span>
            </div>
            <div class="hud-gear-badge" data-gear>1</div>
          </div>
          <div class="hud-rpm-track">
            <div class="hud-rpm-fill" data-rpm-fill></div>
          </div>
          <div class="hud-telemetry-sub">
            <span data-rpm-text>900 RPM</span>
            <span data-cam-badge>CHASE</span>
          </div>
        </div>
      </div>
    `;

    container.appendChild(this.root);

    this.minimapWrap = this.root.querySelector('.hud-minimap-wrap')!;
    this.minimapCanvas = this.root.querySelector('.hud-minimap-canvas')!;
    this.minimapCtx = this.minimapCanvas.getContext('2d')!;
    this.speedValEl = this.root.querySelector('[data-speed]')!;
    this.gearEl = this.root.querySelector('[data-gear]')!;
    this.rpmFillEl = this.root.querySelector('[data-rpm-fill]')!;
    this.rpmTextEl = this.root.querySelector('[data-rpm-text]')!;
    this.camBadgeEl = this.root.querySelector('[data-cam-badge]')!;
    this.toastEl = this.root.querySelector('[data-toast]')!;
    this.controlsHintEl = this.root.querySelector('.hud-controls-hint')!;

    this.raceStat1Label = this.root.querySelector('[data-s1-label]')!;
    this.raceStat1Val = this.root.querySelector('[data-s1-val]')!;
    this.raceStat2Label = this.root.querySelector('[data-s2-label]')!;
    this.raceStat2Val = this.root.querySelector('[data-s2-val]')!;
    this.raceStat3Label = this.root.querySelector('[data-s3-label]')!;
    this.raceStat3Val = this.root.querySelector('[data-s3-val]')!;

    this.root.querySelector('[data-btn-cam]')?.addEventListener('click', () => bus.emit('camera:cycle'));
    this.root.querySelector('[data-btn-recover]')?.addEventListener('click', () => bus.emit('vehicle:recover'));
    this.root.querySelector('[data-btn-pause]')?.addEventListener('click', () => bus.emit('pause:toggle'));

    // Simultaneous multi-touch controls with independent pointer capture
    this.touchRoot = document.createElement('div');
    this.touchRoot.className = 'touch-controls hidden';
    this.touchRoot.innerHTML = `
      <div class="touch-cluster">
        <button class="touch-btn" data-touch="left" aria-label="Steer Left">◀</button>
        <button class="touch-btn" data-touch="right" aria-label="Steer Right">▶</button>
      </div>
      <div class="touch-cluster">
        <button class="touch-btn" data-touch="handbrake" aria-label="Drift">DRIFT</button>
        <button class="touch-btn" data-touch="brake" aria-label="Brake">BRK</button>
        <button class="touch-btn tall" data-touch="throttle" aria-label="Gas">GAS</button>
      </div>
    `;
    container.appendChild(this.touchRoot);

    const bindTouch = (key: 'left' | 'right' | 'throttle' | 'brake' | 'handbrake') => {
      const btn = this.touchRoot.querySelector(`[data-touch="${key}"]`) as HTMLElement;
      const setPressed = (down: boolean) => {
        input.setTouchInput(key, down);
        btn.classList.toggle('pressed', down);
      };
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        try {
          btn.setPointerCapture(e.pointerId);
        } catch {}
        setPressed(true);
      });
      btn.addEventListener('pointerup', () => setPressed(false));
      btn.addEventListener('pointercancel', () => setPressed(false));
      btn.addEventListener('lostpointercapture', () => setPressed(false));
    };
    bindTouch('left');
    bindTouch('right');
    bindTouch('throttle');
    bindTouch('brake');
    bindTouch('handbrake');

    bus.on('toast', ({ message }) => this.showToast(message));
  }

  setVisible(visible: boolean, showTouch: boolean): void {
    this.root.classList.toggle('hidden', !visible);
    this.touchRoot.classList.toggle('hidden', !(visible && showTouch));
    if (this.hintFadeTimeout !== null) {
      window.clearTimeout(this.hintFadeTimeout);
      this.hintFadeTimeout = null;
    }
    if (visible) {
      this.controlsHintEl.classList.remove('faded');
      this.hintFadeTimeout = window.setTimeout(() => {
        this.controlsHintEl.classList.add('faded');
      }, 7500);
    } else {
      this.touchRoot.querySelectorAll('.touch-btn.pressed').forEach((b) => b.classList.remove('pressed'));
    }
  }

  setMinimapVisible(visible: boolean): void {
    this.minimapWrap.classList.toggle('hidden', !visible);
  }

  setCameraMode(mode: CameraModeId): void {
    const label = CAMERA_LABELS[mode];
    const camBtn = this.root.querySelector('[data-btn-cam]');
    if (camBtn) camBtn.textContent = `${label.toUpperCase()} [C]`;
    this.camBadgeEl.textContent = label.toUpperCase();
  }

  computeMapBounds(road: RoadGenerator): void {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const s of road.samples) {
      if (s.position.x < minX) minX = s.position.x;
      if (s.position.x > maxX) maxX = s.position.x;
      if (s.position.z < minZ) minZ = s.position.z;
      if (s.position.z > maxZ) maxZ = s.position.z;
    }
    const pad = 34;
    this.mapBounds = { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
  }

  update(
    telemetry: VehicleTelemetry,
    race: RaceHUDState,
    road: RoadGenerator,
    playerPos: THREE.Vector3,
    playerForward: THREE.Vector3,
    activeGateIdx: number,
    trafficPositions: { x: number; z: number }[] = [],
  ): void {
    this.speedValEl.textContent = String(Math.round(telemetry.speedKmh));
    this.gearEl.textContent = telemetry.gear;

    const rpmPct = Math.max(4, Math.min(100, ((telemetry.rpm - 800) / 6600) * 100));
    this.rpmFillEl.style.width = `${rpmPct.toFixed(1)}%`;
    this.rpmTextEl.textContent = `${Math.round(telemetry.rpm)} RPM`;

    if (race.mode === 'free') {
      this.raceStat1Label.textContent = 'MODE';
      this.raceStat1Val.textContent = 'FREE DRIVE';
      this.raceStat2Label.textContent = 'DISTANCE';
      this.raceStat2Val.textContent = `${race.distanceKm.toFixed(2)} KM`;
      this.raceStat3Label.textContent = 'TIME';
      this.raceStat3Val.textContent = RaceManager.formatTime(race.elapsedMs);
    } else {
      this.raceStat1Label.textContent = 'GATES';
      this.raceStat1Val.textContent = `${race.checkpoint}/${race.totalCheckpoints} (${race.progressPct}%)`;
      this.raceStat2Label.textContent = race.penaltyMs > 0 ? `TIME (+${(race.penaltyMs / 1000).toFixed(0)}s)` : 'TIME';
      this.raceStat2Val.textContent = race.timerStarted ? RaceManager.formatTime(race.elapsedMs) : 'READY';
      this.raceStat3Label.textContent = 'BEST';
      this.raceStat3Val.textContent = race.bestTimeMs ? RaceManager.formatTime(race.bestTimeMs) : '--:--.--';
    }

    if (!this.minimapWrap.classList.contains('hidden')) {
      this.drawMinimap(road, playerPos, playerForward, activeGateIdx, race.mode, trafficPositions);
    }
  }

  private drawMinimap(
    road: RoadGenerator,
    playerPos: THREE.Vector3,
    playerForward: THREE.Vector3,
    activeGateIdx: number,
    mode: string,
    trafficPositions: { x: number; z: number }[],
  ): void {
    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const spanX = Math.max(1, this.mapBounds.maxX - this.mapBounds.minX);
    const spanZ = Math.max(1, this.mapBounds.maxZ - this.mapBounds.minZ);
    const scale = Math.min((w - 20) / spanX, (h - 20) / spanZ);
    const offX = (w - spanX * scale) * 0.5;
    const offY = (h - spanZ * scale) * 0.5;

    const toX = (wx: number) => offX + (wx - this.mapBounds.minX) * scale;
    const toY = (wz: number) => offY + (wz - this.mapBounds.minZ) * scale;

    ctx.beginPath();
    for (let i = 0; i < road.samples.length; i += 2) {
      const p = road.samples[i].position;
      const sx = toX(p.x);
      const sy = toY(p.z);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    if (road.closedLoop) ctx.closePath();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.lineWidth = 4;
    ctx.stroke();

    if (mode === 'timetrial' && road.checkpoints.length > 0) {
      const cp = road.checkpoints[activeGateIdx % road.checkpoints.length];
      ctx.beginPath();
      ctx.arc(toX(cp.sample.position.x), toY(cp.sample.position.z), 5, 0, Math.PI * 2);
      ctx.fillStyle = '#3ad4ff';
      ctx.fill();
    }

    for (const tp of trafficPositions) {
      ctx.beginPath();
      ctx.arc(toX(tp.x), toY(tp.z), 2.8, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.fill();
    }

    const px = toX(playerPos.x);
    const py = toY(playerPos.z);
    const angle = Math.atan2(playerForward.z, playerForward.x);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(6.5, 0);
    ctx.lineTo(-4.5, -4);
    ctx.lineTo(-2.5, 0);
    ctx.lineTo(-4.5, 4);
    ctx.closePath();
    ctx.fillStyle = '#f5c41f';
    ctx.fill();
    ctx.restore();
  }

  showToast(message: string): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.add('visible');
    if (this.toastTimeout !== null) {
      window.clearTimeout(this.toastTimeout);
    }
    this.toastTimeout = window.setTimeout(() => {
      this.toastEl.classList.remove('visible');
    }, 2200);
  }
}
