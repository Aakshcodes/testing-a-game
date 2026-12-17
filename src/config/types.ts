export type QualityPreset = 'high' | 'adaptive' | 'battery';
export type CameraModeId = 'chase' | 'wide' | 'hood' | 'offset';
export type GameModeId = 'timetrial' | 'free';
export type WeatherModeId = 'clear' | 'overcast' | 'mist' | 'rain' | 'snow' | 'storm';
export type TimeOfDayId = 'golden' | 'dawn' | 'day' | 'sunset' | 'twilight' | 'night';
export type RoadStyleId = 'tarmac' | 'avenue' | 'snow' | 'cobble';
export type Vec3Tuple = [number, number, number];

export interface VehicleSpec {
  id: string;
  name: string;
  category: string;
  modelName: 'Vela_GT' | 'Mercedes_C63_DTM' | 'Road_Roller' | 'Road_Roller_ARP35';
  paintOverride?: string;
  rimOverride?: string;
  targetLengthMeters?: number;
  massKg: number;
  wheelbase: number;
  trackWidth: number;
  wheelRadius: number;
  maxEngineForce: number;
  maxBrakeForce: number;
  maxSpeedKmh: number;
  maxSteerAngle: number;
  suspensionStiffness: number;
  suspensionDamping: number;
  suspensionCompression: number;
  suspensionRestLength: number;
  driftGripFactor: number;
  awdSplitFront: number;
}

export interface RoadStyleConfig {
  id: RoadStyleId;
  name: string;
  subtitle: string;
  gripMultiplier: number;
  width: number;
}

export interface RoutePreset {
  id: string;
  name: string;
  subtitle: string;
  closedLoop: boolean;
  targetLengthKm: string;
  gateCount: number;
  seed: number;
  waterLevel: number;
  lakeCenter: Vec3Tuple;
  controlPoints: Vec3Tuple[];
}

export interface ControlBindings {
  accelerate: string;
  brake: string;
  left: string;
  right: string;
  handbrake: string;
  camera: string;
  recover: string;
  headlights: string;
  pause: string;
  map: string;
}

export interface GameSettings {
  quality: QualityPreset;
  shadows: boolean;
  postprocessing: boolean;
  ambientOcclusion: boolean;
  reducedMotion: boolean;
  muted: boolean;
  masterVolume: number;
  engineVolume: number;
  ambienceVolume: number;
  steeringSensitivity: number;
  touchControls: 'auto' | 'on' | 'off';
  trafficEnabled: boolean;
  weather: WeatherModeId;
  timeOfDay: TimeOfDayId;
  bindings: ControlBindings;
}

export interface QualityTierConfig {
  dprCap: number;
  maxPixels: number;
  shadowMapSize: number;
  shadowRange: number;
  drawDistance: number;
  treeCount: number;
  grassCount: number;
  textureSize: number;
  terrainSegments: number;
  waterSegments: number;
  rainCount: number;
  terrainCastShadow: boolean;
  bloom: boolean;
  smaa: boolean;
  n8ao: boolean;
  anisotropy: number;
}
