import * as THREE from 'three';
import { GameModeId, RoutePreset } from '../config/GameConfig';
import { EventBus } from '../core/EventBus';
import { GameState } from '../core/GameState';
import { Buildings } from '../environment/Buildings';
import { RoadGenerator, RoadSample } from '../environment/RoadGenerator';
import { VehicleTelemetry } from '../vehicle/Vehicle';

export interface RaceHUDState {
  mode: GameModeId;
  timerStarted: boolean;
  finished: boolean;
  isNewBest: boolean;
  checkpoint: number;
  totalCheckpoints: number;
  progressPct: number;
  elapsedMs: number;
  penaltyMs: number;
  bestTimeMs: number | null;
  distanceKm: number;
}

export class RaceManager {
  private mode: GameModeId = 'timetrial';
  private timerStarted = false;
  private finished = false;
  private isNewBest = false;
  private nextGateIdx = 1;
  private lastPassedGateIdx = 0;
  private elapsedMs = 0;
  private penaltyMs = 0;
  private distanceMeters = 0;
  private prevPos = new THREE.Vector3();
  private hasPrevPos = false;
  private onFinishCallback?: (state: RaceHUDState) => void;

  constructor(
    private road: RoadGenerator,
    private buildings: Buildings,
    private state: GameState,
    private bus: EventBus,
    private route: RoutePreset,
    onFinish?: (state: RaceHUDState) => void,
  ) {
    this.onFinishCallback = onFinish;
  }

  startMode(mode: GameModeId, startPos: THREE.Vector3): void {
    this.mode = mode;
    this.timerStarted = false;
    this.finished = false;
    this.isNewBest = false;
    this.nextGateIdx = 1;
    this.lastPassedGateIdx = 0;
    this.elapsedMs = 0;
    this.penaltyMs = 0;
    this.distanceMeters = 0;
    this.prevPos.copy(startPos);
    this.hasPrevPos = true;

    const showGates = mode === 'timetrial';
    this.buildings.setCheckpointsVisible(showGates, this.nextGateIdx);
  }

  notifyPedalInput(throttle: number, brake: number): void {
    if (!this.timerStarted && !this.finished && (throttle > 0.05 || brake > 0.05)) {
      this.timerStarted = true;
    }
  }

  applyRecoveryPenalty(): RoadSample {
    if (this.mode === 'timetrial' && this.timerStarted && !this.finished) {
      this.penaltyMs += 3000;
      this.bus.emit('toast', { message: 'RECOVERED TO GATE (+3.0s PENALTY)' });
    } else {
      this.bus.emit('toast', { message: 'VEHICLE RECOVERED' });
    }
    const gate = this.road.checkpoints[this.lastPassedGateIdx] ?? this.road.checkpoints[0];
    this.hasPrevPos = false;
    return gate.sample;
  }

  notifyTeleport(newPos: THREE.Vector3): void {
    this.prevPos.copy(newPos);
    this.hasPrevPos = true;
  }

  update(vehiclePos: THREE.Vector3, _telemetry: VehicleTelemetry, dt: number): void {
    if (this.finished) return;

    if (this.timerStarted || this.mode === 'free') {
      this.elapsedMs += dt * 1000;
    }

    if (this.hasPrevPos) {
      this.distanceMeters += vehiclePos.distanceTo(this.prevPos);
    }
    this.prevPos.copy(vehiclePos);
    this.hasPrevPos = true;

    if (this.mode !== 'timetrial') return;

    const gateCount = this.road.checkpoints.length;
    const targetGate = this.road.checkpoints[this.nextGateIdx % gateCount];
    const dist = vehiclePos.distanceTo(targetGate.sample.position);

    if (dist < targetGate.width * 0.92) {
      this.lastPassedGateIdx = this.nextGateIdx % gateCount;

      if (this.route.closedLoop) {
        if (this.nextGateIdx === 0) {
          this.completeRun();
          return;
        }
        this.nextGateIdx = (this.nextGateIdx + 1) % gateCount;
      } else {
        if (this.nextGateIdx === gateCount - 1) {
          this.completeRun();
          return;
        }
        this.nextGateIdx++;
      }

      const gateLabel =
        this.nextGateIdx === 0 || (!this.route.closedLoop && this.nextGateIdx === gateCount - 1)
          ? 'FINAL SECTOR — TO FINISH'
          : `GATE ${this.lastPassedGateIdx} CLEARED`;
      this.bus.emit('toast', { message: gateLabel });
      this.buildings.setCheckpointsVisible(true, this.nextGateIdx);
    }
  }

  private completeRun(): void {
    this.finished = true;
    const finalMs = this.elapsedMs + this.penaltyMs;
    this.isNewBest = this.state.recordRunTime(this.route.id, finalMs);
    this.buildings.setCheckpointsVisible(false, 0);
    this.onFinishCallback?.(this.getHUDState());
  }

  getActiveCheckpointIndex(): number {
    return this.nextGateIdx;
  }

  getHUDState(): RaceHUDState {
    const gateCount = this.road.checkpoints.length;
    const totalGates = this.route.closedLoop ? gateCount : gateCount - 1;
    const cleared = this.finished
      ? totalGates
      : this.nextGateIdx === 0 && this.route.closedLoop
        ? totalGates - 1
        : Math.max(0, this.nextGateIdx - 1);

    return {
      mode: this.mode,
      timerStarted: this.timerStarted,
      finished: this.finished,
      isNewBest: this.isNewBest,
      checkpoint: cleared,
      totalCheckpoints: totalGates,
      progressPct: Math.min(100, Math.round((cleared / Math.max(1, totalGates)) * 100)),
      elapsedMs: this.elapsedMs + this.penaltyMs,
      penaltyMs: this.penaltyMs,
      bestTimeMs: this.state.records.bestTimeMs[this.route.id] ?? null,
      distanceKm: this.distanceMeters / 1000,
    };
  }

  static formatTime(ms: number): string {
    const totalSec = Math.max(0, ms / 1000);
    const mins = Math.floor(totalSec / 60);
    const secs = Math.floor(totalSec % 60);
    const hundredths = Math.floor((ms % 1000) / 10);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
  }
}
