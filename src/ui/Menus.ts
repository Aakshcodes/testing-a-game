import gsap from 'gsap';
import {
  DEFAULT_BINDINGS,
  GameModeId,
  QualityPreset,
  ROAD_STYLES,
  ROUTE_PRESETS,
  RoadStyleId,
  TIME_ZONE_OPTIONS,
  TimeOfDayId,
  VEHICLE_ROSTER,
  WEATHER_OPTIONS,
  WeatherModeId,
} from '../config/GameConfig';
import { GameState } from '../core/GameState';
import { InputManager } from '../core/InputManager';
import { RaceHUDState, RaceManager } from '../gameplay/RaceManager';

export interface MenuCallbacks {
  onDriveStart: () => void;
  onResume: () => void;
  onRestart: () => void;
  onRecover: () => void;
  onReturnToTitle: () => void;
  onApplySettings: () => void;
  onSelectRouteOrStyle: () => void;
  onSelectVehicle: () => void;
  onSelectGameMode: () => void;
}

export class Menus {
  readonly loadingEl: HTMLDivElement;
  readonly titleEl: HTMLDivElement;
  readonly pauseEl: HTMLDivElement;
  readonly settingsEl: HTMLDivElement;
  readonly resultsEl: HTMLDivElement;

  private loadingFill: HTMLElement;
  private loadingStatus: HTMLElement;
  private settingsReturnTarget: 'title' | 'pause' = 'title';
  private activeSettingsTab: 'graphics' | 'audio' | 'controls' = 'graphics';

  constructor(
    private container: HTMLElement,
    private state: GameState,
    private input: InputManager,
    private callbacks: MenuCallbacks,
  ) {
    this.loadingEl = document.createElement('div');
    this.loadingEl.className = 'loading-screen';
    this.loadingEl.innerHTML = `
      <div class="loading-brand">ALTAVIA</div>
      <div class="loading-subtitle">VELORA ALPINE RUN · 1984 GT</div>
      <div class="loading-bar-wrap"><div class="loading-bar-fill" data-load-fill></div></div>
      <div class="loading-status" data-load-status>Loading 3D assets...</div>
    `;
    this.loadingFill = this.loadingEl.querySelector('[data-load-fill]')!;
    this.loadingStatus = this.loadingEl.querySelector('[data-load-status]')!;

    this.titleEl = document.createElement('div');
    this.titleEl.className = 'title-overlay hidden';

    this.pauseEl = document.createElement('div');
    this.pauseEl.className = 'modal-backdrop hidden';

    this.settingsEl = document.createElement('div');
    this.settingsEl.className = 'modal-backdrop hidden';

    this.resultsEl = document.createElement('div');
    this.resultsEl.className = 'modal-backdrop hidden';

    this.container.append(
      this.loadingEl,
      this.titleEl,
      this.pauseEl,
      this.settingsEl,
      this.resultsEl,
    );
  }

  setLoadingProgress(percent: number, status: string): void {
    this.loadingFill.style.width = `${Math.min(100, Math.max(0, percent))}%`;
    this.loadingStatus.textContent = status;
  }

  hideLoading(): void {
    gsap.to(this.loadingEl, {
      opacity: 0,
      duration: 0.35,
      onComplete: () => {
        this.loadingEl.classList.add('hidden');
        this.loadingEl.style.opacity = '1';
      },
    });
  }

  showTitleScreen(): void {
    this.pauseEl.classList.add('hidden');
    this.settingsEl.classList.add('hidden');
    this.resultsEl.classList.add('hidden');
    this.renderTitleOverlay();
    this.titleEl.classList.remove('hidden');
  }

  hideAll(): void {
    this.titleEl.classList.add('hidden');
    this.pauseEl.classList.add('hidden');
    this.settingsEl.classList.add('hidden');
    this.resultsEl.classList.add('hidden');
  }

  showPauseMenu(): void {
    this.titleEl.classList.add('hidden');
    this.settingsEl.classList.add('hidden');
    this.resultsEl.classList.add('hidden');
    this.renderPauseMenu();
    this.pauseEl.classList.remove('hidden');
  }

  showResults(race: RaceHUDState): void {
    this.titleEl.classList.add('hidden');
    this.pauseEl.classList.add('hidden');
    this.settingsEl.classList.add('hidden');
    const route = ROUTE_PRESETS.find((r) => r.id === this.state.selectedRouteId) ?? ROUTE_PRESETS[0];

    this.resultsEl.innerHTML = `
      <div class="menu-panel">
        <div class="menu-kicker">${race.isNewBest ? 'NEW STAGE RECORD' : 'STAGE COMPLETE'}</div>
        <h2 class="menu-title">${route.name}</h2>
        <p class="menu-desc">
          Finish Time: <b>${RaceManager.formatTime(race.elapsedMs)}</b><br/>
          Penalties: <b>+${(race.penaltyMs / 1000).toFixed(1)}s</b><br/>
          Best Saved: <b>${race.bestTimeMs ? RaceManager.formatTime(race.bestTimeMs) : RaceManager.formatTime(race.elapsedMs)}</b>
        </p>
        <div class="btn-row">
          <button class="btn primary" data-res-retry>Drive Again</button>
          <button class="btn" data-res-free>Free Drive</button>
          <button class="btn" data-res-title>Title Screen</button>
        </div>
      </div>
    `;
    this.resultsEl.classList.remove('hidden');

    this.resultsEl.querySelector('[data-res-retry]')?.addEventListener('click', () => this.callbacks.onRestart());
    this.resultsEl.querySelector('[data-res-free]')?.addEventListener('click', () => {
      this.state.gameMode = 'free';
      this.callbacks.onRestart();
    });
    this.resultsEl.querySelector('[data-res-title]')?.addEventListener('click', () => this.callbacks.onReturnToTitle());
  }

  private renderTitleOverlay(): void {
    const route = ROUTE_PRESETS.find((r) => r.id === this.state.selectedRouteId) ?? ROUTE_PRESETS[0];
    const veh = VEHICLE_ROSTER.find((v) => v.id === this.state.selectedVehicleId) ?? VEHICLE_ROSTER[0];
    const roadStyle = ROAD_STYLES.find((s) => s.id === this.state.selectedRoadStyle) ?? ROAD_STYLES[0];
    const best = this.state.records.bestTimeMs[route.id];

    this.titleEl.innerHTML = `
      <div class="title-header">
        <div class="title-identity">
          <div class="racing-badge">VELORA ALPINE PASS · ${veh.name.toUpperCase()}</div>
          <h1 class="hero-title">ALTAVIA</h1>
          <div class="hero-route-meta">
            <span>${route.targetLengthKm} · ${roadStyle.name} · ${veh.category}</span>
            ${best ? `<span>· Best: <b>${RaceManager.formatTime(best)}</b></span>` : ''}
          </div>
        </div>
        <div class="title-top-controls">
          ${
            this.state.activeRendererLabel !== 'WebGL 2'
              ? `<button class="pill-btn" data-retry-webgl2 title="WebGL 2 unavailable — click to retry">Retry WebGL 2</button>`
              : ''
          }
          <select class="pill-select" data-title-tod aria-label="Time of Day">
            ${TIME_ZONE_OPTIONS.map(
              (tz) => `<option value="${tz.id}" ${this.state.settings.timeOfDay === tz.id ? 'selected' : ''}>Sky: ${tz.label}</option>`,
            ).join('')}
          </select>
          <select class="pill-select" data-title-weather aria-label="Weather Mode">
            ${WEATHER_OPTIONS.map(
              (w) => `<option value="${w.id}" ${this.state.settings.weather === w.id ? 'selected' : ''}>Weather: ${w.label}</option>`,
            ).join('')}
          </select>
          <select class="pill-select" data-title-quality aria-label="Quality Preset">
            <option value="high" ${this.state.settings.quality === 'high' ? 'selected' : ''}>Quality: High</option>
            <option value="adaptive" ${this.state.settings.quality === 'adaptive' ? 'selected' : ''}>Quality: Adaptive</option>
            <option value="battery" ${this.state.settings.quality === 'battery' ? 'selected' : ''}>Battery Saver</option>
          </select>
          <button class="pill-btn" data-title-settings>Settings</button>
        </div>
      </div>

      <div class="title-footer">
        <div class="title-selectors">
          <div class="chip-row" aria-label="Vehicle Selection">
            ${VEHICLE_ROSTER.map(
              (v) => `
              <button class="pill-btn ${v.id === this.state.selectedVehicleId ? 'active' : ''}" data-veh="${v.id}">
                ${v.name}
              </button>`,
            ).join('')}
          </div>
          <div class="chip-row" aria-label="Road Style">
            ${ROAD_STYLES.map(
              (rs) => `
              <button class="pill-btn ${rs.id === this.state.selectedRoadStyle ? 'active' : ''}" data-road-style="${rs.id}">
                ${rs.name}
              </button>`,
            ).join('')}
          </div>
          <div class="chip-row">
            ${ROUTE_PRESETS.map(
              (r) => `
              <button class="pill-btn ${r.id === this.state.selectedRouteId ? 'active' : ''}" data-route="${r.id}">
                ${r.name} (${r.targetLengthKm})
              </button>`,
            ).join('')}
            <button class="pill-btn ${this.state.gameMode === 'timetrial' ? 'active' : ''}" data-mode="timetrial">Time Trial</button>
            <button class="pill-btn ${this.state.gameMode === 'free' ? 'active' : ''}" data-mode="free">Free Drive</button>
          </div>
        </div>

        <button class="start-cta" data-action="start">Start Drive</button>
      </div>
    `;

    this.titleEl.querySelectorAll('[data-veh]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = (btn as HTMLElement).dataset.veh!;
        if (id !== this.state.selectedVehicleId) {
          this.state.selectedVehicleId = id;
          this.callbacks.onSelectVehicle();
          this.renderTitleOverlay();
        }
      });
    });

    this.titleEl.querySelectorAll('[data-road-style]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = (btn as HTMLElement).dataset.roadStyle as RoadStyleId;
        if (id !== this.state.selectedRoadStyle) {
          this.state.selectedRoadStyle = id;
          this.callbacks.onSelectRouteOrStyle();
          this.renderTitleOverlay();
        }
      });
    });

    this.titleEl.querySelectorAll('[data-route]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = (btn as HTMLElement).dataset.route!;
        if (id !== this.state.selectedRouteId) {
          this.state.selectedRouteId = id;
          this.callbacks.onSelectRouteOrStyle();
          this.renderTitleOverlay();
        }
      });
    });

    this.titleEl.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.state.gameMode = (btn as HTMLElement).dataset.mode as GameModeId;
        this.callbacks.onSelectGameMode();
        this.renderTitleOverlay();
      });
    });

    this.titleEl.querySelector('[data-retry-webgl2]')?.addEventListener('click', () => {
      window.location.reload();
    });

    this.titleEl.querySelector('[data-title-tod]')?.addEventListener('change', (e) => {
      this.state.settings.timeOfDay = (e.target as HTMLSelectElement).value as TimeOfDayId;
      this.state.saveSettings();
      this.callbacks.onApplySettings();
    });

    this.titleEl.querySelector('[data-title-weather]')?.addEventListener('change', (e) => {
      this.state.settings.weather = (e.target as HTMLSelectElement).value as WeatherModeId;
      this.state.saveSettings();
      this.callbacks.onApplySettings();
    });

    this.titleEl.querySelector('[data-title-quality]')?.addEventListener('change', (e) => {
      const q = (e.target as HTMLSelectElement).value as QualityPreset;
      this.state.settings.quality = q;
      this.state.settings.postprocessing = q !== 'battery';
      this.state.saveSettings();
      this.callbacks.onApplySettings();
    });

    this.titleEl.querySelector('[data-title-settings]')?.addEventListener('click', () => {
      this.settingsReturnTarget = 'title';
      this.titleEl.classList.add('hidden');
      this.renderSettings();
      this.settingsEl.classList.remove('hidden');
    });

    this.titleEl.querySelector('[data-action="start"]')?.addEventListener('click', () => {
      this.callbacks.onDriveStart();
    });
  }

  private renderPauseMenu(): void {
    const isFallback = this.state.activeRendererLabel !== 'WebGL 2';
    this.pauseEl.innerHTML = `
      <div class="menu-panel">
        <div class="menu-kicker">PAUSED · RENDERER: ${this.state.activeRendererLabel}</div>
        <h2 class="menu-title">Stage Paused</h2>
        ${
          isFallback
            ? `<p class="menu-desc">WebGL 2 unavailable; running lightweight perspective renderer. Enable hardware acceleration and reload to retry WebGL 2.</p>`
            : ''
        }
        <div class="btn-row" style="flex-direction:column;">
          ${
            isFallback
              ? `<button class="btn" data-p="retry-webgl2">Retry WebGL 2</button>`
              : ''
          }
          <button class="btn primary" data-p="resume">Resume Drive</button>
          <button class="btn" data-p="recover">Reset to Last Gate (+3s) [R]</button>
          <button class="btn" data-p="restart">Restart Run</button>
          <button class="btn" data-p="mute">${this.state.settings.muted ? 'Unmute Sound' : 'Mute Sound'}</button>
          <button class="btn" data-p="settings">Settings</button>
          <button class="btn" data-p="title">Title Screen</button>
        </div>
      </div>
    `;

    this.pauseEl.querySelector('[data-p="retry-webgl2"]')?.addEventListener('click', () => window.location.reload());
    this.pauseEl.querySelector('[data-p="resume"]')?.addEventListener('click', () => this.callbacks.onResume());
    this.pauseEl.querySelector('[data-p="recover"]')?.addEventListener('click', () => {
      this.callbacks.onRecover();
      this.callbacks.onResume();
    });
    this.pauseEl.querySelector('[data-p="restart"]')?.addEventListener('click', () => this.callbacks.onRestart());
    this.pauseEl.querySelector('[data-p="mute"]')?.addEventListener('click', () => {
      this.state.settings.muted = !this.state.settings.muted;
      this.state.saveSettings();
      this.callbacks.onApplySettings();
      this.renderPauseMenu();
    });
    this.pauseEl.querySelector('[data-p="settings"]')?.addEventListener('click', () => {
      this.settingsReturnTarget = 'pause';
      this.pauseEl.classList.add('hidden');
      this.renderSettings();
      this.settingsEl.classList.remove('hidden');
    });
    this.pauseEl.querySelector('[data-p="title"]')?.addEventListener('click', () => this.callbacks.onReturnToTitle());
  }

  private renderSettings(): void {
    const s = this.state.settings;
    let bodyHtml = '';

    if (this.activeSettingsTab === 'graphics') {
      bodyHtml = `
        <div class="setting-row">
          <label>Preset (High / Adaptive / Battery)</label>
          <select data-s="quality">
            <option value="high" ${s.quality === 'high' ? 'selected' : ''}>High (Laptop/Desktop)</option>
            <option value="adaptive" ${s.quality === 'adaptive' ? 'selected' : ''}>Adaptive (Mobile/Smooth)</option>
            <option value="battery" ${s.quality === 'battery' ? 'selected' : ''}>Battery Saver</option>
          </select>
        </div>
        <div class="setting-row">
          <label>Time of Day</label>
          <select data-s="tod">
            ${TIME_ZONE_OPTIONS.map(
              (tz) => `<option value="${tz.id}" ${s.timeOfDay === tz.id ? 'selected' : ''}>${tz.label}</option>`,
            ).join('')}
          </select>
        </div>
        <div class="setting-row">
          <label>Weather</label>
          <select data-s="weather">
            ${WEATHER_OPTIONS.map(
              (w) => `<option value="${w.id}" ${s.weather === w.id ? 'selected' : ''}>${w.label}</option>`,
            ).join('')}
          </select>
        </div>
        <div class="setting-row">
          <label>Dynamic Shadows</label>
          <input type="checkbox" ${s.shadows ? 'checked' : ''} data-s="shadows" />
        </div>
        <div class="setting-row">
          <label>Postprocessing (Bloom &amp; ACES)</label>
          <input type="checkbox" ${s.postprocessing ? 'checked' : ''} data-s="post" />
        </div>
        <div class="setting-row">
          <label>Reduced Camera Motion</label>
          <input type="checkbox" ${s.reducedMotion ? 'checked' : ''} data-s="reduced" />
        </div>
        <div class="setting-row">
          <label>Alpine Traffic (Free Drive)</label>
          <input type="checkbox" ${s.trafficEnabled ? 'checked' : ''} data-s="traffic" />
        </div>
      `;
    } else if (this.activeSettingsTab === 'audio') {
      bodyHtml = `
        <div class="setting-row">
          <label>Mute All Sound</label>
          <input type="checkbox" ${s.muted ? 'checked' : ''} data-a="mute" />
        </div>
        <div class="setting-row">
          <label>Master Volume (${Math.round(s.masterVolume * 100)}%)</label>
          <input type="range" min="0" max="1" step="0.05" value="${s.masterVolume}" data-a="master" />
        </div>
        <div class="setting-row">
          <label>Engine &amp; Tyres (${Math.round(s.engineVolume * 100)}%)</label>
          <input type="range" min="0" max="1" step="0.05" value="${s.engineVolume}" data-a="engine" />
        </div>
        <div class="setting-row">
          <label>Wind &amp; Rain (${Math.round(s.ambienceVolume * 100)}%)</label>
          <input type="range" min="0" max="1" step="0.05" value="${s.ambienceVolume}" data-a="ambience" />
        </div>
      `;
    } else {
      const bindKeys: { key: keyof typeof DEFAULT_BINDINGS; label: string }[] = [
        { key: 'accelerate', label: 'Accelerate' },
        { key: 'brake', label: 'Brake / Reverse' },
        { key: 'left', label: 'Steer Left' },
        { key: 'right', label: 'Steer Right' },
        { key: 'handbrake', label: 'Brake / Drift' },
        { key: 'camera', label: 'Cycle Camera' },
        { key: 'recover', label: 'Reset to Gate' },
        { key: 'headlights', label: 'Headlights' },
      ];
      bodyHtml = `
        <div class="setting-row">
          <label>Steering Sensitivity (${s.steeringSensitivity.toFixed(2)})</label>
          <input type="range" min="0.5" max="1.6" step="0.05" value="${s.steeringSensitivity}" data-c="sens" />
        </div>
        <div class="setting-row">
          <label>Touch Controls</label>
          <select data-c="touch">
            <option value="auto" ${s.touchControls === 'auto' ? 'selected' : ''}>Auto-Detect</option>
            <option value="on" ${s.touchControls === 'on' ? 'selected' : ''}>Always On</option>
            <option value="off" ${s.touchControls === 'off' ? 'selected' : ''}>Off</option>
          </select>
        </div>
        ${bindKeys
          .map(
            (b) => `
          <div class="setting-row">
            <label>${b.label}</label>
            <button class="hud-pill-btn" data-remap="${b.key}">${s.bindings[b.key]}</button>
          </div>`,
          )
          .join('')}
      `;
    }

    this.settingsEl.innerHTML = `
      <div class="menu-panel">
        <div class="menu-kicker">OPTIONS</div>
        <h2 class="menu-title">Settings</h2>
        <div class="tabs">
          <button class="tab-btn ${this.activeSettingsTab === 'graphics' ? 'active' : ''}" data-tab="graphics">Graphics</button>
          <button class="tab-btn ${this.activeSettingsTab === 'audio' ? 'active' : ''}" data-tab="audio">Audio</button>
          <button class="tab-btn ${this.activeSettingsTab === 'controls' ? 'active' : ''}" data-tab="controls">Controls</button>
        </div>
        ${bodyHtml}
        <div class="btn-row">
          <button class="btn primary" data-settings-done>Done</button>
        </div>
      </div>
    `;

    this.settingsEl.querySelectorAll('[data-tab]').forEach((el) => {
      el.addEventListener('click', () => {
        this.activeSettingsTab = (el as HTMLElement).dataset.tab as 'graphics' | 'audio' | 'controls';
        this.renderSettings();
      });
    });

    this.settingsEl.querySelector('[data-s="quality"]')?.addEventListener('change', (e) => {
      const val = (e.target as HTMLSelectElement).value as QualityPreset;
      s.quality = val;
      s.postprocessing = val !== 'battery';
      this.callbacks.onApplySettings();
      this.renderSettings();
    });
    this.settingsEl.querySelector('[data-s="tod"]')?.addEventListener('change', (e) => {
      s.timeOfDay = (e.target as HTMLSelectElement).value as TimeOfDayId;
      this.callbacks.onApplySettings();
    });
    this.settingsEl.querySelector('[data-s="weather"]')?.addEventListener('change', (e) => {
      s.weather = (e.target as HTMLSelectElement).value as WeatherModeId;
      this.callbacks.onApplySettings();
    });
    this.settingsEl.querySelector('[data-s="shadows"]')?.addEventListener('change', (e) => {
      s.shadows = (e.target as HTMLInputElement).checked;
      this.callbacks.onApplySettings();
    });
    this.settingsEl.querySelector('[data-s="post"]')?.addEventListener('change', (e) => {
      s.postprocessing = (e.target as HTMLInputElement).checked;
      this.callbacks.onApplySettings();
    });
    this.settingsEl.querySelector('[data-s="reduced"]')?.addEventListener('change', (e) => {
      s.reducedMotion = (e.target as HTMLInputElement).checked;
      this.callbacks.onApplySettings();
    });
    this.settingsEl.querySelector('[data-s="traffic"]')?.addEventListener('change', (e) => {
      s.trafficEnabled = (e.target as HTMLInputElement).checked;
      this.callbacks.onApplySettings();
    });

    this.settingsEl.querySelector('[data-a="mute"]')?.addEventListener('change', (e) => {
      s.muted = (e.target as HTMLInputElement).checked;
      this.callbacks.onApplySettings();
    });
    this.settingsEl.querySelector('[data-a="master"]')?.addEventListener('input', (e) => {
      s.masterVolume = parseFloat((e.target as HTMLInputElement).value);
      this.callbacks.onApplySettings();
    });
    this.settingsEl.querySelector('[data-a="engine"]')?.addEventListener('input', (e) => {
      s.engineVolume = parseFloat((e.target as HTMLInputElement).value);
      this.callbacks.onApplySettings();
    });
    this.settingsEl.querySelector('[data-a="ambience"]')?.addEventListener('input', (e) => {
      s.ambienceVolume = parseFloat((e.target as HTMLInputElement).value);
      this.callbacks.onApplySettings();
    });

    this.settingsEl.querySelector('[data-c="sens"]')?.addEventListener('input', (e) => {
      s.steeringSensitivity = parseFloat((e.target as HTMLInputElement).value);
      this.callbacks.onApplySettings();
    });
    this.settingsEl.querySelector('[data-c="touch"]')?.addEventListener('change', (e) => {
      s.touchControls = (e.target as HTMLSelectElement).value as 'auto' | 'on' | 'off';
      this.callbacks.onApplySettings();
    });
    this.settingsEl.querySelectorAll('[data-remap]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const keyName = (btn as HTMLElement).dataset.remap as keyof typeof DEFAULT_BINDINGS;
        btn.textContent = 'Press key...';
        this.input.captureNextKey((code) => {
          s.bindings[keyName] = code;
          this.callbacks.onApplySettings();
          this.renderSettings();
        });
      });
    });

    this.settingsEl.querySelector('[data-settings-done]')?.addEventListener('click', () => {
      this.state.saveSettings();
      this.callbacks.onApplySettings();
      this.settingsEl.classList.add('hidden');
      if (this.settingsReturnTarget === 'pause') {
        this.showPauseMenu();
      } else {
        this.showTitleScreen();
      }
    });
  }
}
