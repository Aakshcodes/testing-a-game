import type { ControlBindings, GameSettings, QualityPreset, QualityTierConfig, TimeOfDayId, WeatherModeId } from './types';

export const TIME_ZONE_OPTIONS: { id: TimeOfDayId; label: string }[] = [
  { id: 'golden', label: 'Golden Hour' },
  { id: 'dawn', label: 'Alpine Dawn' },
  { id: 'day', label: 'High Alpine Day' },
  { id: 'sunset', label: 'Alpenglow Sunset' },
  { id: 'twilight', label: 'Blue Hour' },
  { id: 'night', label: 'Starlit Night' },
];

export const DEFAULT_BINDINGS: ControlBindings = {
  accelerate: 'KeyW',
  brake: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  handbrake: 'Space',
  camera: 'KeyC',
  recover: 'KeyR',
  headlights: 'KeyH',
  pause: 'Escape',
  map: 'KeyM',
};

export function detectDefaultQuality(): QualityPreset {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'high';
  }
  const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  const cores = navigator.hardwareConcurrency ?? 4;
  const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 8;
  const smallViewport = Math.min(window.innerWidth, window.innerHeight) < 600;
  if (cores <= 2 || mem <= 2) return 'battery';
  if (isTouch || smallViewport || mem <= 4) return 'adaptive';
  return 'high';
}

export const DEFAULT_SETTINGS: GameSettings = {
  quality: detectDefaultQuality(),
  shadows: true,
  postprocessing: true,
  ambientOcclusion: false,
  reducedMotion: false,
  muted: false,
  masterVolume: 0.78,
  engineVolume: 0.88,
  ambienceVolume: 0.65,
  steeringSensitivity: 1.0,
  touchControls: 'auto',
  trafficEnabled: true,
  weather: 'clear',
  timeOfDay: 'golden',
  bindings: { ...DEFAULT_BINDINGS },
};

export const WEATHER_OPTIONS: readonly { id: WeatherModeId; label: string }[] = [
  { id: 'clear', label: 'Clear' },
  { id: 'overcast', label: 'Overcast' },
  { id: 'mist', label: 'Valley Mist' },
  { id: 'rain', label: 'Alpine Rain' },
  { id: 'snow', label: 'Snowfall' },
  { id: 'storm', label: 'Thunderstorm' },
];

export const QUALITY_CONFIG: Record<QualityPreset, QualityTierConfig> = {
  high: {
    dprCap: 1.5,
    maxPixels: 2560 * 1440,
    shadowMapSize: 2048,
    shadowRange: 95,
    drawDistance: 980,
    treeCount: 960,
    grassCount: 1200,
    textureSize: 768,
    terrainSegments: 180,
    waterSegments: 64,
    rainCount: 1400,
    terrainCastShadow: false,
    bloom: true,
    smaa: true,
    n8ao: false,
    anisotropy: 16,
  },
  adaptive: {
    dprCap: 1.25,
    maxPixels: 1600 * 900,
    shadowMapSize: 1024,
    shadowRange: 74,
    drawDistance: 720,
    treeCount: 640,
    grassCount: 680,
    textureSize: 512,
    terrainSegments: 140,
    waterSegments: 48,
    rainCount: 800,
    terrainCastShadow: false,
    bloom: true,
    smaa: false,
    n8ao: false,
    anisotropy: 8,
  },
  battery: {
    dprCap: 1.0,
    maxPixels: 960 * 540,
    shadowMapSize: 1024,
    shadowRange: 62,
    drawDistance: 500,
    treeCount: 320,
    grassCount: 280,
    textureSize: 512,
    terrainSegments: 110,
    waterSegments: 32,
    rainCount: 420,
    terrainCastShadow: false,
    bloom: false,
    smaa: false,
    n8ao: false,
    anisotropy: 4,
  },
};
