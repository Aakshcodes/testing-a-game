import {
  CameraModeId,
  DEFAULT_SETTINGS,
  GameModeId,
  GameSettings,
  ROAD_STYLES,
  ROUTE_PRESETS,
  RoadStyleId,
  VEHICLE_ROSTER,
} from '../config/GameConfig';

export type PlayPhase = 'loading' | 'title' | 'intro_swoop' | 'playing' | 'paused' | 'results';

export interface BestRecords {
  bestTimeMs: Record<string, number>;
}

const SETTINGS_KEY = 'altavia_velora_settings_v2';
const RECORDS_KEY = 'altavia_velora_records_v2';

export class GameState {
  phase: PlayPhase = 'loading';
  gameMode: GameModeId = 'timetrial';
  selectedRouteId: string = ROUTE_PRESETS[0].id;
  selectedVehicleId: string = VEHICLE_ROSTER[0].id;
  selectedRoadStyle: RoadStyleId = ROAD_STYLES[0].id;
  cameraMode: CameraModeId = 'chase';
  headlightsOn = false;
  minimapVisible = true;
  activeRendererLabel = 'WebGL 2';
  settings: GameSettings;
  records: BestRecords;

  constructor() {
    this.settings = this.loadSettings();
    this.records = this.loadRecords();
  }

  private loadSettings(): GameSettings {
    const defaults = structuredClone(DEFAULT_SETTINGS);
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw) as Partial<GameSettings>;
      const validQuality = parsed.quality === 'high' || parsed.quality === 'adaptive' || parsed.quality === 'battery';
      const validWeather =
        parsed.weather === 'clear' ||
        parsed.weather === 'overcast' ||
        parsed.weather === 'mist' ||
        parsed.weather === 'rain' ||
        parsed.weather === 'snow' ||
        parsed.weather === 'storm';
      const validTod =
        parsed.timeOfDay === 'golden' ||
        parsed.timeOfDay === 'dawn' ||
        parsed.timeOfDay === 'day' ||
        parsed.timeOfDay === 'sunset' ||
        parsed.timeOfDay === 'twilight' ||
        parsed.timeOfDay === 'night';
      const validTouch = parsed.touchControls === 'auto' || parsed.touchControls === 'on' || parsed.touchControls === 'off';

      return {
        ...defaults,
        ...parsed,
        quality: validQuality ? parsed.quality! : defaults.quality,
        weather: validWeather ? parsed.weather! : defaults.weather,
        timeOfDay: validTod ? parsed.timeOfDay! : defaults.timeOfDay,
        touchControls: validTouch ? parsed.touchControls! : defaults.touchControls,
        trafficEnabled: typeof parsed.trafficEnabled === 'boolean' ? parsed.trafficEnabled : defaults.trafficEnabled,
        bindings: {
          ...defaults.bindings,
          ...(parsed.bindings ?? {}),
        },
      };
    } catch {
      return defaults;
    }
  }

  saveSettings(): void {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
    } catch {
      // Ignore quota errors
    }
  }

  private loadRecords(): BestRecords {
    try {
      const raw = localStorage.getItem(RECORDS_KEY);
      if (!raw) return { bestTimeMs: {} };
      return JSON.parse(raw) as BestRecords;
    } catch {
      return { bestTimeMs: {} };
    }
  }

  saveRecords(): void {
    try {
      localStorage.setItem(RECORDS_KEY, JSON.stringify(this.records));
    } catch {
      // Ignore quota errors
    }
  }

  recordRunTime(routeId: string, ms: number): boolean {
    const prev = this.records.bestTimeMs[routeId];
    if (prev === undefined || ms < prev) {
      this.records.bestTimeMs[routeId] = Math.round(ms);
      this.saveRecords();
      return true;
    }
    return false;
  }
}
