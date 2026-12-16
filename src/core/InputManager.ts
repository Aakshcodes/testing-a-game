import { ControlBindings } from '../config/GameConfig';
import { EventBus } from './EventBus';

export interface DrivingInput {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
}

export class InputManager {
  private heldKeys = new Set<string>();
  private touchState = {
    left: false,
    right: false,
    throttle: false,
    brake: false,
    handbrake: false,
  };
  private bindings: ControlBindings;
  private sensitivity = 1.0;
  private bus: EventBus;
  private remapListener: ((code: string) => void) | null = null;
  private active = true;

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (this.remapListener) {
      e.preventDefault();
      const cb = this.remapListener;
      this.remapListener = null;
      cb(e.code);
      return;
    }

    if (!this.active) return;

    if (e.code === this.bindings.pause && !e.repeat) {
      this.bus.emit('pause:toggle');
      return;
    }
    if (e.code === this.bindings.camera && !e.repeat) {
      this.bus.emit('camera:cycle');
    }
    if (e.code === this.bindings.recover && !e.repeat) {
      this.bus.emit('vehicle:recover');
    }
    if (e.code === this.bindings.headlights && !e.repeat) {
      this.bus.emit('vehicle:headlights');
    }
    if (e.code === this.bindings.map && !e.repeat) {
      this.bus.emit('minimap:toggle');
    }

    if (
      e.code === 'Space' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    this.heldKeys.add(e.code);
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.heldKeys.delete(e.code);
  };

  private readonly onBlur = (): void => {
    this.clearAll();
  };

  private readonly onVisibilityChange = (): void => {
    if (document.hidden) {
      this.clearAll();
    }
  };

  constructor(bus: EventBus, bindings: ControlBindings, sensitivity: number) {
    this.bus = bus;
    this.bindings = bindings;
    this.sensitivity = sensitivity;

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  setBindings(bindings: ControlBindings, sensitivity: number): void {
    this.bindings = bindings;
    this.sensitivity = sensitivity;
  }

  setGameplayActive(active: boolean): void {
    this.active = active;
    if (!active) {
      this.clearHeldMotion();
    }
  }

  captureNextKey(cb: (code: string) => void): void {
    this.remapListener = cb;
  }

  setTouchInput(key: keyof InputManager['touchState'], pressed: boolean): void {
    this.touchState[key] = pressed;
  }

  clearHeldMotion(): void {
    this.heldKeys.clear();
    this.touchState.left = false;
    this.touchState.right = false;
    this.touchState.throttle = false;
    this.touchState.brake = false;
    this.touchState.handbrake = false;
  }

  clearAll(): void {
    this.clearHeldMotion();
  }

  getDrivingInput(): DrivingInput {
    let throttle =
      this.heldKeys.has(this.bindings.accelerate) || this.heldKeys.has('ArrowUp') || this.touchState.throttle
        ? 1
        : 0;
    let brake =
      this.heldKeys.has(this.bindings.brake) || this.heldKeys.has('ArrowDown') || this.touchState.brake ? 1 : 0;

    let steer = 0;
    if (this.heldKeys.has(this.bindings.left) || this.heldKeys.has('ArrowLeft') || this.touchState.left) {
      steer += 1;
    }
    if (this.heldKeys.has(this.bindings.right) || this.heldKeys.has('ArrowRight') || this.touchState.right) {
      steer -= 1;
    }

    let handbrake = this.heldKeys.has(this.bindings.handbrake) || this.touchState.handbrake;

    // Gamepad support (standard mapping)
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const pad of pads) {
      if (!pad || !pad.connected) continue;
      const axisX = pad.axes[0] ?? 0;
      if (Math.abs(axisX) > 0.1) {
        steer -= axisX * this.sensitivity;
      }
      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;
      if (rt > 0.05) throttle = Math.max(throttle, rt);
      if (lt > 0.05) brake = Math.max(brake, lt);
      if (pad.buttons[0]?.pressed || pad.buttons[1]?.pressed) {
        handbrake = true;
      }
      break;
    }

    steer = Math.max(-1, Math.min(1, steer * this.sensitivity));

    return {
      throttle: Math.min(1, Math.max(0, throttle)),
      brake: Math.min(1, Math.max(0, brake)),
      steer,
      handbrake,
    };
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
  }
}
