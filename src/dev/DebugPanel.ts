import Stats from 'stats.js';
import { Pane } from 'tweakpane';
import type { GameState } from '../core/GameState';
import type { Renderer } from '../core/Renderer';
import type { VehicleTelemetry } from '../vehicle/Vehicle';

export interface DebugPanelCallbacks {
  onApplySettings: () => void;
  getTelemetry: () => VehicleTelemetry | null;
}

interface TweakpaneBinding<T = unknown> {
  on(event: 'change', handler: (ev: { value: T }) => void): TweakpaneBinding<T>;
}

interface TweakpaneFolder {
  addBinding<T extends object, K extends keyof T>(
    obj: T,
    key: K,
    params?: Record<string, unknown>,
  ): TweakpaneBinding<T[K]>;
}

interface TweakpaneRoot extends TweakpaneFolder {
  addFolder(params: { title: string; expanded?: boolean }): TweakpaneFolder;
  dispose(): void;
}

export class DebugPanel {
  private readonly stats: Stats;
  private readonly pane: TweakpaneRoot;
  private readonly wrapper: HTMLDivElement;
  private visible = false;

  private readonly telemetryReadout = {
    speedKmh: 0,
    rpm: 900,
    gear: '1',
    contacts: 4,
    exposure: 1.06,
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'F8') {
      e.preventDefault();
      this.setVisible(!this.visible);
    }
  };

  constructor(
    state: GameState,
    renderer: Renderer | null,
    callbacks: DebugPanelCallbacks,
  ) {
    this.stats = new Stats();
    this.stats.showPanel(0);
    this.stats.dom.style.position = 'fixed';
    this.stats.dom.style.top = '8px';
    this.stats.dom.style.left = '8px';
    this.stats.dom.style.zIndex = '60';
    this.stats.dom.style.display = 'none';
    document.body.appendChild(this.stats.dom);

    this.wrapper = document.createElement('div');
    this.wrapper.style.position = 'fixed';
    this.wrapper.style.top = '8px';
    this.wrapper.style.right = '8px';
    this.wrapper.style.zIndex = '60';
    this.wrapper.style.width = '265px';
    this.wrapper.style.display = 'none';
    document.body.appendChild(this.wrapper);

    this.pane = new Pane({
      title: 'ALTAVIA Dev Tuning (F8)',
      container: this.wrapper,
    }) as unknown as TweakpaneRoot;

    const envFolder = this.pane.addFolder({ title: 'Atmosphere & Render' });
    envFolder
      .addBinding(state.settings, 'timeOfDay', {
        label: 'Time',
        options: {
          'Golden Hour': 'golden',
          'Alpine Dawn': 'dawn',
          'High Day': 'day',
          Sunset: 'sunset',
          'Blue Hour': 'twilight',
          Night: 'night',
        },
      })
      .on('change', () => callbacks.onApplySettings());
    envFolder
      .addBinding(state.settings, 'weather', {
        label: 'Weather',
        options: {
          Clear: 'clear',
          Overcast: 'overcast',
          'Valley Mist': 'mist',
          'Alpine Rain': 'rain',
          Snowfall: 'snow',
          Thunderstorm: 'storm',
        },
      })
      .on('change', () => callbacks.onApplySettings());
    envFolder
      .addBinding(state.settings, 'quality', {
        label: 'Quality',
        options: { High: 'high', Adaptive: 'adaptive', Battery: 'battery' },
      })
      .on('change', () => callbacks.onApplySettings());
    envFolder
      .addBinding(state.settings, 'postprocessing', { label: 'Post-FX' })
      .on('change', () => callbacks.onApplySettings());
    envFolder
      .addBinding(state.settings, 'trafficEnabled', { label: 'Free Traffic' })
      .on('change', () => callbacks.onApplySettings());

    if (renderer) {
      this.telemetryReadout.exposure = renderer.webgl.toneMappingExposure;
      envFolder
        .addBinding(this.telemetryReadout, 'exposure', {
          label: 'Exposure',
          min: 0.6,
          max: 1.8,
          step: 0.02,
        })
        .on('change', (ev) => {
          renderer.webgl.toneMappingExposure = ev.value;
        });
    }

    const telFolder = this.pane.addFolder({ title: 'Vehicle Telemetry' });
    telFolder.addBinding(this.telemetryReadout, 'speedKmh', { label: 'km/h', readonly: true });
    telFolder.addBinding(this.telemetryReadout, 'rpm', { label: 'RPM', readonly: true });
    telFolder.addBinding(this.telemetryReadout, 'gear', { label: 'Gear', readonly: true });
    telFolder.addBinding(this.telemetryReadout, 'contacts', { label: 'Wheel Hits', readonly: true });

    window.addEventListener('keydown', this.onKeyDown);
  }

  private refreshTelemetry(getTelemetry: () => VehicleTelemetry | null): void {
    const t = getTelemetry();
    if (!t) return;
    this.telemetryReadout.speedKmh = Math.round(t.speedKmh);
    this.telemetryReadout.rpm = Math.round(t.rpm);
    this.telemetryReadout.gear = t.gear;
    this.telemetryReadout.contacts = t.wheelsInContact;
  }

  private telemetrySource: (() => VehicleTelemetry | null) | null = null;

  bindTelemetrySource(fn: () => VehicleTelemetry | null): void {
    this.telemetrySource = fn;
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.stats.dom.style.display = visible ? 'block' : 'none';
    this.wrapper.style.display = visible ? 'block' : 'none';
  }

  begin(): void {
    if (this.visible) {
      this.stats.begin();
      if (this.telemetrySource) {
        this.refreshTelemetry(this.telemetrySource);
      }
    }
  }

  end(): void {
    if (this.visible) {
      this.stats.end();
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.pane.dispose();
    this.stats.dom.remove();
    this.wrapper.remove();
  }
}
