import * as THREE from 'three';
import { AudioManager } from '../audio/AudioManager';
import { CAMERA_LABELS, CameraManager } from '../camera/CameraManager';
import { QUALITY_CONFIG, ROUTE_PRESETS, VEHICLE_ROSTER } from '../config/GameConfig';
import { Buildings } from '../environment/Buildings';
import { RoadGenerator } from '../environment/RoadGenerator';
import { TerrainGenerator } from '../environment/TerrainGenerator';
import { Vegetation } from '../environment/Vegetation';
import { Water } from '../environment/Water';
import { RaceManager } from '../gameplay/RaceManager';
import { TrafficAI } from '../gameplay/TrafficAI';
import { ResourceManager } from '../optimization/ResourceManager';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { FallbackRenderer } from '../rendering/FallbackRenderer';
import { Lighting } from '../rendering/Lighting';
import { PostProcessing } from '../rendering/PostProcessing';
import { Sky } from '../rendering/Sky';
import { HUD } from '../ui/HUD';
import { Menus } from '../ui/Menus';
import { Vehicle } from '../vehicle/Vehicle';
import { WeatherSystem } from '../weather/WeatherSystem';
import { AssetManager } from './AssetManager';
import { EventBus } from './EventBus';
import { GameLoop } from './GameLoop';
import { GameState } from './GameState';
import { InputManager } from './InputManager';
import { Renderer } from './Renderer';

export class Engine {
  private readonly bus = new EventBus();
  private readonly state = new GameState();
  private readonly assets = new AssetManager();
  private readonly worldResources = new ResourceManager();
  private readonly vehicleResources = new ResourceManager();

  private readonly renderer: Renderer | null = null;
  private readonly fallbackRenderer: FallbackRenderer | null = null;
  private readonly scene = new THREE.Scene();
  private readonly cameraManager: CameraManager;
  private readonly postProcessing: PostProcessing | null = null;
  private readonly sky: Sky | null = null;
  private readonly lighting: Lighting | null = null;
  private readonly weather: WeatherSystem;
  private readonly audio: AudioManager;
  private readonly input: InputManager;
  private readonly hud: HUD;
  private readonly menus: Menus;
  private readonly loop: GameLoop;

  private physics!: PhysicsWorld;
  private road!: RoadGenerator;
  private terrain!: TerrainGenerator;
  private water!: Water;
  private vegetation!: Vegetation;
  private buildings!: Buildings;
  private raceManager!: RaceManager;
  private traffic: TrafficAI | null = null;
  private vehicle: Vehicle | null = null;

  private worldGroup = new THREE.Group();
  private elapsedTime = 0;
  private prevSpeedMps = 0;
  private adaptiveCheckTimer = 0;
  private avgFrameMs = 16.7;
  private slowQualityChecks = 0;
  private autoScaledQuality = false;
  private lowBatteryChecks = 0;
  private autoScaledBattery = false;
  private spawnToken = 0;
  private worldToken = 0;
  private readonly tmpForward = new THREE.Vector3();
  private debugPanel: { begin: () => void; end: () => void; dispose: () => void } | null = null;

  private constructor(container: HTMLElement) {
    this.cameraManager = new CameraManager(window.innerWidth / Math.max(1, window.innerHeight));

    if (Renderer.isWebGL2Available()) {
      this.renderer = new Renderer(container, this.state.settings);
      this.state.activeRendererLabel = 'WebGL 2';
      this.postProcessing = new PostProcessing(
        this.renderer.webgl,
        this.scene,
        this.cameraManager.camera,
        this.state.settings,
      );
      this.sky = new Sky(this.renderer.webgl, new ResourceManager());
      this.scene.add(this.sky.dome);
      this.lighting = new Lighting(this.scene, this.state.settings);
    } else {
      this.fallbackRenderer = new FallbackRenderer(container);
      this.state.activeRendererLabel = 'Canvas 2D Fallback';
    }

    this.weather = new WeatherSystem(new ResourceManager(), QUALITY_CONFIG[this.state.settings.quality].rainCount);
    this.scene.add(this.weather.rainPoints);
    this.scene.add(this.worldGroup);

    this.audio = new AudioManager(this.state.settings);
    this.input = new InputManager(
      this.bus,
      this.state.settings.bindings,
      this.state.settings.steeringSensitivity,
    );
    this.input.setGameplayActive(false);

    this.hud = new HUD(container, this.bus, this.input);
    this.menus = new Menus(container, this.state, this.input, {
      onDriveStart: () => this.startDriveFromTitle(),
      onResume: () => this.resumeGame(),
      onRestart: () => this.restartRun(),
      onRecover: () => this.recoverVehicle(),
      onReturnToTitle: () => this.returnToTitle(),
      onApplySettings: () => this.applySettings(),
      onSelectRouteOrStyle: () => void this.reloadRoute(),
      onSelectVehicle: () => void this.swapVehicle(),
      onSelectGameMode: () => this.syncGameMode(),
    });

    this.loop = new GameLoop({
      onFixedUpdate: (dt) => this.fixedUpdate(dt),
      onRender: (dt, alpha) => this.renderFrame(dt, alpha),
    });

    this.bindEvents();
  }

  static async create(container: HTMLElement): Promise<Engine> {
    const engine = new Engine(container);
    await engine.init();
    return engine;
  }

  private async init(): Promise<void> {
    this.menus.setLoadingProgress(10, 'Initializing Rapier 120 Hz physics...');
    this.physics = await PhysicsWorld.create();

    const selectedSpec =
      VEHICLE_ROSTER.find((v) => v.id === this.state.selectedVehicleId) ?? VEHICLE_ROSTER[0];

    await this.assets.loadCriticalAssets(selectedSpec.modelName, (done, total, name) => {
      const pct = 15 + Math.round((done / total) * 55);
      this.menus.setLoadingProgress(pct, `Loading ${name}.glb (${done}/${total})...`);
    });

    this.menus.setLoadingProgress(75, 'Constructing alpine pass & procedural PBR maps...');
    this.buildWorld(this.state.selectedRouteId);

    this.menus.setLoadingProgress(90, `Positioning ${selectedSpec.name} on start grid...`);
    await this.spawnPlayerVehicle();

    this.menus.setLoadingProgress(98, 'Tuning golden-hour lighting...');
    this.applySettings();

    // Stream remaining trees, signs & optional landmarks in the background after Title is live
    void this.assets.loadSecondaryAssets();

    if (import.meta.env.DEV) {
      await this.initDevTools();
    }

    this.menus.setLoadingProgress(100, 'Ready');
    this.state.phase = 'title';
    this.menus.hideLoading();
    this.menus.showTitleScreen();
    this.loop.start();
  }

  private async initDevTools(): Promise<void> {
    try {
      const { DebugPanel } = await import('../dev/DebugPanel');
      const panel = new DebugPanel(this.state, this.renderer, {
        onApplySettings: () => this.applySettings(),
        getTelemetry: () => this.vehicle?.getTelemetry() ?? null,
      });
      panel.bindTelemetrySource(() => this.vehicle?.getTelemetry() ?? null);
      this.debugPanel = panel;
    } catch {
      // Optional dev tools
    }
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.onResize);
    window.visualViewport?.addEventListener('resize', this.onResize);
    window.addEventListener('orientationchange', this.onOrientationChange);
    window.addEventListener('keydown', this.onTitleKeyDown);
    document.addEventListener('visibilitychange', this.onVisibilityPause);
    window.addEventListener('blur', this.onBlurPause);

    this.bus.on('camera:cycle', () => {
      if (this.state.phase !== 'playing') return;
      const mode = this.cameraManager.cycleMode();
      this.state.cameraMode = mode;
      this.hud.setCameraMode(mode);
      this.bus.emit('toast', { message: `CAMERA: ${CAMERA_LABELS[mode]}` });
    });

    this.bus.on('vehicle:recover', () => {
      if (this.state.phase !== 'playing') return;
      this.recoverVehicle();
    });

    this.bus.on('vehicle:headlights', () => {
      if (!this.vehicle) return;
      const on = this.vehicle.toggleHeadlights();
      this.state.headlightsOn = on;
      this.bus.emit('toast', { message: on ? 'HEADLIGHTS ON' : 'HEADLIGHTS OFF' });
    });

    this.bus.on('minimap:toggle', () => {
      this.state.minimapVisible = !this.state.minimapVisible;
      this.hud.setMinimapVisible(this.state.minimapVisible);
    });

    this.bus.on('pause:toggle', () => {
      if (this.state.phase === 'playing') {
        this.pauseGame();
      } else if (this.state.phase === 'paused') {
        this.resumeGame();
      }
    });
  }

  private readonly onTitleKeyDown = (e: KeyboardEvent): void => {
    if (
      this.state.phase === 'title' &&
      e.code === 'Enter' &&
      this.menus.settingsEl.classList.contains('hidden')
    ) {
      e.preventDefault();
      this.startDriveFromTitle();
    }
  };

  private readonly onResize = (): void => {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.renderer?.resize(w, h, this.state.settings);
    this.fallbackRenderer?.resize(w, h);
    this.cameraManager.resize(w / h);
    this.postProcessing?.resize(w, h);
  };

  private readonly onOrientationChange = (): void => {
    // Clear held inputs on screen rotation while preserving vehicle position, velocity, and lap timer
    this.input.clearHeldMotion();
    window.setTimeout(() => this.onResize(), 80);
  };

  private readonly onBlurPause = (): void => {
    this.input.clearHeldMotion();
    if (this.state.phase === 'playing') {
      this.pauseGame();
    }
  };

  private readonly onVisibilityPause = (): void => {
    if (document.hidden) {
      this.input.clearHeldMotion();
      if (this.state.phase === 'playing') {
        this.pauseGame();
      }
    }
  };

  private buildWorld(routeId: string): void {
    this.traffic?.dispose();
    this.traffic = null;
    this.worldGroup.clear();
    this.worldResources.disposeAll();
    this.physics.clearStaticWorld();

    const route = ROUTE_PRESETS.find((r) => r.id === routeId) ?? ROUTE_PRESETS[0];
    const q = QUALITY_CONFIG[this.state.settings.quality];
    const anisotropy = Math.min(q.anisotropy, this.renderer?.maxAnisotropy ?? q.anisotropy);
    const roadTexSize = q.textureSize;
    const terrainTexSize = Math.max(256, Math.floor(q.textureSize * 0.5));

    this.road = new RoadGenerator(
      route,
      this.state.selectedRoadStyle,
      this.assets,
      this.physics,
      this.worldResources,
      anisotropy,
      roadTexSize,
    );
    this.terrain = new TerrainGenerator(
      route,
      this.road,
      this.physics,
      this.worldResources,
      anisotropy,
      terrainTexSize,
      q.terrainSegments,
      q.terrainCastShadow,
    );
    this.water = new Water(this.road.waterLevel, this.road.lakeCenter, this.worldResources, q.waterSegments);
    this.vegetation = new Vegetation(
      this.terrain,
      this.road,
      this.assets,
      q.treeCount,
      q.grassCount,
      route.seed,
      this.worldResources,
    );
    this.buildings = new Buildings(
      this.road,
      this.terrain,
      this.assets,
      this.physics,
      this.worldResources,
    );
    this.traffic = new TrafficAI(this.road, this.physics, this.worldResources, 6);
    this.syncTrafficEnabled();

    this.raceManager = new RaceManager(
      this.road,
      this.buildings,
      this.state,
      this.bus,
      route,
      (finalState) => {
        this.state.phase = 'results';
        this.input.setGameplayActive(false);
        this.loop.setPaused(true);
        this.audio.setPaused(true);
        this.hud.setVisible(false, false);
        this.menus.showResults(finalState);
      },
    );

    this.worldGroup.add(
      this.terrain.mesh,
      this.road.group,
      this.water.mesh,
      this.vegetation.group,
      this.buildings.group,
      this.traffic.group,
    );

    this.cameraManager.setOcclusionTargets([this.terrain.mesh, this.buildings.group]);
    this.hud.computeMapBounds(this.road);
  }

  private async spawnPlayerVehicle(): Promise<void> {
    const myToken = ++this.spawnToken;

    if (this.vehicle) {
      this.scene.remove(this.vehicle.root);
      this.scene.remove(this.vehicle.effects.mesh);
      this.vehicle.dispose();
      this.vehicleResources.disposeAll();
      this.vehicle = null;
    }

    const spec =
      VEHICLE_ROSTER.find((v) => v.id === this.state.selectedVehicleId) ?? VEHICLE_ROSTER[0];
    await this.assets.ensureModelLoaded(spec.modelName);

    // Abort if a newer spawn was requested while loading the GLB
    if (myToken !== this.spawnToken) return;

    const startSample = this.road.samples[0];
    const spawnPos = startSample.position.clone().add(new THREE.Vector3(0, 0.08, 0));
    const dummy = new THREE.Object3D();
    dummy.position.copy(spawnPos);
    dummy.lookAt(spawnPos.clone().add(startSample.tangent));

    this.vehicle = new Vehicle(
      spec,
      spawnPos,
      dummy.quaternion,
      this.assets,
      this.physics,
      this.vehicleResources,
    );

    const autoLights = this.state.settings.timeOfDay === 'night' || this.state.settings.timeOfDay === 'twilight';
    this.vehicle.setHeadlights(autoLights);
    this.state.headlightsOn = autoLights;

    this.scene.add(this.vehicle.root);
    this.scene.add(this.vehicle.effects.mesh);

    this.raceManager.startMode(this.state.gameMode, spawnPos);
  }

  private async swapVehicle(): Promise<void> {
    await this.spawnPlayerVehicle();
    if (this.vehicle && this.state.phase === 'playing') {
      this.cameraManager.snapToVehicle(this.vehicle.root);
    }
  }

  private async reloadRoute(): Promise<void> {
    const token = ++this.worldToken;
    this.buildWorld(this.state.selectedRouteId);
    await this.spawnPlayerVehicle();
    if (token !== this.worldToken) return;
    this.applySettings();
  }

  private syncTrafficEnabled(): void {
    const active = this.state.gameMode === 'free' && this.state.settings.trafficEnabled;
    this.traffic?.setEnabled(active);
  }

  private syncGameMode(): void {
    this.syncTrafficEnabled();
    if (this.vehicle) {
      this.raceManager.startMode(this.state.gameMode, this.vehicle.root.position);
    }
  }

  private applySettings(): void {
    const s = this.state.settings;
    this.renderer?.applySettings(s);
    this.lighting?.applySettings(s);
    this.postProcessing?.rebuild(s);
    if (this.sky && this.lighting) {
      this.sky.applyAtmosphere(this.scene, s.timeOfDay, s.weather);
      this.lighting.syncWithSky(this.sky.state);
      this.road.setNightMode(this.sky.state.isNight);
    }
    this.weather.setParticleBudget(QUALITY_CONFIG[s.quality].rainCount);
    this.weather.setWeather(s.weather);
    this.input.setBindings(s.bindings, s.steeringSensitivity);
    this.audio.applySettings(s);
    this.syncTrafficEnabled();

    if (this.vehicle && this.sky) {
      if (this.sky.state.isNight && !this.state.headlightsOn) {
        this.vehicle.setHeadlights(true);
        this.state.headlightsOn = true;
      } else if (!this.sky.state.isNight && this.state.phase === 'title' && this.state.headlightsOn) {
        this.vehicle.setHeadlights(false);
        this.state.headlightsOn = false;
      }
    }

    if (this.state.phase === 'playing') {
      this.hud.setVisible(true, this.shouldShowTouch());
    }
  }

  private shouldShowTouch(): boolean {
    if (this.state.settings.touchControls === 'on') return true;
    if (this.state.settings.touchControls === 'off') return false;
    return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  }

  private startDriveFromTitle(): void {
    this.audio.unlock();
    this.menus.hideAll();
    this.state.phase = 'intro_swoop';
    this.cameraManager.beginIntroSwoop();
    this.input.setGameplayActive(true);
    this.loop.setPaused(false);
    this.audio.setPaused(false);
    this.hud.setCameraMode(this.state.cameraMode);
    this.hud.setVisible(true, this.shouldShowTouch());
    this.hud.setMinimapVisible(this.state.minimapVisible);
  }

  private pauseGame(): void {
    if (this.state.phase !== 'playing') return;
    this.state.phase = 'paused';
    this.input.setGameplayActive(false);
    this.loop.setPaused(true);
    this.audio.setPaused(true);
    this.hud.setVisible(false, false);
    this.menus.showPauseMenu();
  }

  private resumeGame(): void {
    if (this.state.phase !== 'paused') return;
    this.state.phase = 'playing';
    this.menus.hideAll();
    this.input.setGameplayActive(true);
    this.loop.setPaused(false);
    this.loop.resetAccumulator();
    this.audio.setPaused(false);
    this.hud.setVisible(true, this.shouldShowTouch());
  }

  private restartRun(): void {
    this.menus.hideAll();
    void this.spawnPlayerVehicle().then(() => {
      this.state.phase = 'playing';
      this.input.setGameplayActive(true);
      this.loop.setPaused(false);
      this.loop.resetAccumulator();
      this.audio.setPaused(false);
      if (this.vehicle) {
        this.cameraManager.snapToVehicle(this.vehicle.root);
      }
      this.hud.setCameraMode(this.state.cameraMode);
      this.hud.setVisible(true, this.shouldShowTouch());
    });
  }

  private returnToTitle(): void {
    this.state.phase = 'title';
    this.input.setGameplayActive(false);
    this.loop.setPaused(false);
    this.audio.setPaused(false);
    this.hud.setVisible(false, false);
    void this.spawnPlayerVehicle();
    this.menus.showTitleScreen();
  }

  private recoverVehicle(): void {
    if (!this.vehicle) return;
    if (this.state.gameMode === 'timetrial') {
      const gateSample = this.raceManager.applyRecoveryPenalty();
      this.vehicle.recoverTo(gateSample.position, gateSample.tangent);
      this.raceManager.notifyTeleport(this.vehicle.root.position);
    } else {
      const pos = this.vehicle.root.position;
      const { sample } = this.road.getNearestRoadInfo(pos.x, pos.z);
      this.vehicle.recoverTo(sample.position, sample.tangent);
      this.raceManager.notifyTeleport(this.vehicle.root.position);
      this.bus.emit('toast', { message: 'VEHICLE RECOVERED' });
    }
    this.cameraManager.snapToVehicle(this.vehicle.root);
  }

  private fixedUpdate(fixedDt: number): void {
    if (!this.vehicle) return;

    const canDrive = this.state.phase === 'playing' || this.state.phase === 'intro_swoop';
    const drivingInput = canDrive
      ? this.input.getDrivingInput()
      : { throttle: 0, brake: 0, steer: 0, handbrake: true };

    if (this.state.phase === 'playing') {
      this.raceManager.notifyPedalInput(drivingInput.throttle, drivingInput.brake);
    }

    const surfaceGrip =
      this.road.baseGripMultiplier *
      (this.state.settings.weather === 'snow' ? 0.86 : 1 - this.weather.wetness * 0.2);
    this.traffic?.stepPhysics(fixedDt, this.vehicle.root.position);
    this.vehicle.stepPhysics(drivingInput, fixedDt, surfaceGrip);
    this.physics.step(fixedDt);
    this.vehicle.captureLatestPhysicsTransform();

    const lv = this.vehicle.chassisBody.linvel();
    const speed = Math.hypot(lv.x, lv.y, lv.z);
    const speedDrop = this.prevSpeedMps - speed;
    this.prevSpeedMps = speed;

    if (canDrive && speedDrop > 4.2) {
      this.cameraManager.addCollisionImpulse(speedDrop);
      this.audio.triggerCollision(speedDrop);
    }

    if (this.vehicle.root.position.y < -14) {
      this.recoverVehicle();
    }
  }

  private renderFrame(frameDt: number, alpha: number): void {
    this.debugPanel?.begin();
    this.elapsedTime += frameDt;
    const frameMs = Math.min(100, Math.max(1, frameDt * 1000));
    this.avgFrameMs = this.avgFrameMs * 0.92 + frameMs * 0.08;

    if (this.renderer && (this.state.phase === 'playing' || this.state.phase === 'title')) {
      this.adaptiveCheckTimer += frameDt;
      if (this.adaptiveCheckTimer > 1.4) {
        this.adaptiveCheckTimer = 0;
        if (this.state.settings.quality === 'adaptive') {
          const resized = this.renderer.stepAdaptiveResolution(this.avgFrameMs, this.state.settings);
          if (resized) {
            this.postProcessing?.resize(window.innerWidth, window.innerHeight);
          }
          if (!this.autoScaledBattery && this.renderer.getAdaptiveScale() <= 0.65 && this.avgFrameMs > 36.0) {
            this.lowBatteryChecks++;
            if (this.lowBatteryChecks >= 3) {
              this.autoScaledBattery = true;
              this.state.settings.quality = 'battery';
              this.state.settings.postprocessing = false;
              this.applySettings();
              this.bus.emit('toast', { message: 'BATTERY SAVER ENABLED FOR SMOOTH FPS' });
            }
          } else {
            this.lowBatteryChecks = 0;
          }
        } else if (this.state.settings.quality === 'high' && !this.autoScaledQuality) {
          if (this.avgFrameMs > 29.0) {
            this.slowQualityChecks++;
            if (this.slowQualityChecks >= 2) {
              this.autoScaledQuality = true;
              this.state.settings.quality = 'adaptive';
              this.applySettings();
              this.bus.emit('toast', { message: 'ADAPTIVE GRAPHICS ENABLED FOR SMOOTH FPS' });
            }
          } else {
            this.slowQualityChecks = 0;
          }
        }
      }
    }

    this.traffic?.updateRender(alpha);

    if (this.vehicle) {
      this.vehicle.updateRenderTransform(alpha, frameDt, this.cameraManager.camera.position);
      const telemetry = this.vehicle.getTelemetry();

      if (this.state.phase === 'title') {
        this.cameraManager.updateTitleHero(this.vehicle.root, this.elapsedTime);
      } else if (this.state.phase === 'intro_swoop') {
        const done = this.cameraManager.updateIntroSwoop(this.vehicle.root, frameDt, this.state.settings);
        if (done) {
          this.state.phase = 'playing';
        }
      } else {
        this.cameraManager.update(this.vehicle.root, telemetry, frameDt, this.state.settings);
      }

      if (this.state.phase === 'playing' || this.state.phase === 'intro_swoop') {
        this.raceManager.update(this.vehicle.root.position, telemetry, frameDt);
        this.tmpForward.set(0, 0, 1).applyQuaternion(this.vehicle.root.quaternion).normalize();
        this.hud.update(
          telemetry,
          this.raceManager.getHUDState(),
          this.road,
          this.vehicle.root.position,
          this.tmpForward,
          this.raceManager.getActiveCheckpointIndex(),
          this.traffic?.getMapPositions() ?? [],
        );
      }

      this.audio.update(
        telemetry,
        this.state.settings.weather,
        this.state.phase === 'playing' || this.state.phase === 'intro_swoop',
      );
      if (this.lighting && this.sky) {
        this.lighting.updateFollowTarget(this.vehicle.root.position, this.sky.state.sunDirection);
      }
      this.weather.update(
        this.state.settings.weather,
        this.vehicle.root.position,
        frameDt,
        this.state.settings.reducedMotion,
        this.renderer?.webgl.getPixelRatio() ?? 1,
      );
      this.sky?.setLightning(this.weather.lightningFlash);
      if (this.weather.consumeThunderStrike()) {
        this.audio.triggerThunder();
      }
    }

    this.road.setWetness(this.weather.wetness);
    this.terrain.setAtmosphereState(this.weather.wetness, this.state.settings.weather === 'snow');
    this.vegetation.update(this.elapsedTime, this.weather.windStrength);
    this.buildings.update(this.elapsedTime);

    if (this.postProcessing && this.sky) {
      this.sky.update(this.elapsedTime, this.cameraManager.camera.position);
      this.water.update(
        this.elapsedTime,
        this.sky.state.sunDirection,
        this.sky.state.sunColor,
        this.sky.state.skyZenithColor,
        this.sky.state.skyHorizonColor,
        this.sky.state.fogColor,
        this.sky.state.fogDensity,
      );
      this.postProcessing.render(frameDt);
    } else if (this.fallbackRenderer && this.vehicle) {
      this.fallbackRenderer.render(
        this.cameraManager.camera,
        this.road,
        this.vehicle.root.position,
        this.vehicle.root.quaternion,
      );
    }

    this.debugPanel?.end();
  }

  dispose(): void {
    this.loop.stop();
    window.removeEventListener('resize', this.onResize);
    window.visualViewport?.removeEventListener('resize', this.onResize);
    window.removeEventListener('orientationchange', this.onOrientationChange);
    window.removeEventListener('keydown', this.onTitleKeyDown);
    document.removeEventListener('visibilitychange', this.onVisibilityPause);
    window.removeEventListener('blur', this.onBlurPause);
    this.debugPanel?.dispose();
    this.traffic?.dispose();
    this.input.dispose();
    this.audio.dispose();
    this.vehicle?.dispose();
    this.postProcessing?.dispose();
    this.sky?.dispose();
    this.worldResources.disposeAll();
    this.vehicleResources.disposeAll();
    this.physics?.dispose();
    this.renderer?.dispose();
    this.fallbackRenderer?.dispose();
  }
}
