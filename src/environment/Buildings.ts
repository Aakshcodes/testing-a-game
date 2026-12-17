import * as THREE from 'three';
import { AssetManager, getNetworkProfile } from '../core/AssetManager';
import { ResourceManager } from '../optimization/ResourceManager';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { RoadGenerator } from './RoadGenerator';
import { TerrainGenerator } from './TerrainGenerator';

interface CheckpointGateVisual {
  group: THREE.Group;
  beaconMaterials: THREE.MeshStandardMaterial[];
}

export class Buildings {
  readonly group = new THREE.Group();
  readonly checkpointGates: CheckpointGateVisual[] = [];
  private startBannerMat!: THREE.MeshStandardMaterial;

  constructor(
    road: RoadGenerator,
    terrain: TerrainGenerator,
    assets: AssetManager,
    physics: PhysicsWorld,
    resources: ResourceManager,
  ) {
    this.group.name = 'BuildingsAndLandmarks';

    this.buildStartGantry(road, physics, resources);
    const worldGen = resources.generation;

    if (assets.hasModel('Chalet')) {
      this.placeVeloraChalet(road, terrain, assets, physics, resources);
    } else {
      void assets
        .ensureModelLoaded('Chalet')
        .then(() => {
          if (resources.generation !== worldGen) return;
          this.placeVeloraChalet(road, terrain, assets, physics, resources);
        })
        .catch(() => {});
    }

    this.buildCheckpointGates(road, resources);

    if (getNetworkProfile() !== 'slow') {
      void assets
        .ensureModelLoaded('Alpine_Villa')
        .then(() => {
          if (resources.generation !== worldGen) return;
          this.placeAlpineVilla(road, terrain, assets, physics, resources);
        })
        .catch(() => {});
    }
  }

  private buildStartGantry(road: RoadGenerator, physics: PhysicsWorld, resources: ResourceManager): void {
    const s = road.samples[0];
    const span = road.roadWidth + 2.8;
    const gantry = new THREE.Group();
    gantry.position.copy(s.position);
    gantry.lookAt(s.position.clone().add(s.tangent));

    const pillarMat = resources.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x22262e, metalness: 0.72, roughness: 0.35 }),
    );
    this.startBannerMat = resources.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x14171f,
        emissive: 0xf5b82e,
        emissiveIntensity: 0.45,
        roughness: 0.35,
      }),
    );

    const pillarGeo = resources.trackGeometry(new THREE.BoxGeometry(0.42, 6.2, 0.42));
    const leftPillar = new THREE.Mesh(pillarGeo, pillarMat);
    leftPillar.position.set(-span * 0.5, 2.75, 0);
    leftPillar.castShadow = true;

    const rightPillar = new THREE.Mesh(pillarGeo, pillarMat);
    rightPillar.position.set(span * 0.5, 2.75, 0);
    rightPillar.castShadow = true;

    const beamGeo = resources.trackGeometry(new THREE.BoxGeometry(span + 0.6, 0.96, 0.65));
    const beam = new THREE.Mesh(beamGeo, this.startBannerMat);
    beam.position.set(0, 5.55, 0);
    beam.castShadow = true;

    gantry.add(leftPillar, rightPillar, beam);
    this.group.add(gantry);

    gantry.updateMatrixWorld(true);
    const lpWorld = new THREE.Vector3();
    const rpWorld = new THREE.Vector3();
    leftPillar.getWorldPosition(lpWorld);
    rightPillar.getWorldPosition(rpWorld);
    physics.addStaticBox(0.22, 2.9, 0.22, lpWorld, gantry.quaternion);
    physics.addStaticBox(0.22, 2.9, 0.22, rpWorld, gantry.quaternion);
  }

  private placeVeloraChalet(
    road: RoadGenerator,
    terrain: TerrainGenerator,
    assets: AssetManager,
    physics: PhysicsWorld,
    resources: ResourceManager,
  ): void {
    const s = road.samples[Math.min(road.samples.length - 1, 14)];
    const sidePos = s.position.clone().addScaledVector(s.right, road.roadWidth * 0.5 + 11.2);
    const groundY = terrain.getHeightAt(sidePos.x, sidePos.z);

    const chalet = assets.cloneModel('Chalet');
    chalet.position.set(sidePos.x, groundY - 0.18, sidePos.z);
    chalet.lookAt(s.position.x, groundY - 0.18, s.position.z);
    chalet.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    resources.trackObject(chalet);
    this.group.add(chalet);

    const plinth = new THREE.Mesh(
      resources.trackGeometry(new THREE.BoxGeometry(8.5, 2.4, 7.1)),
      resources.trackMaterial(new THREE.MeshStandardMaterial({ color: 0x4b4f56, roughness: 0.94 })),
    );
    plinth.position.set(0, -1.18, 0);
    plinth.receiveShadow = true;
    chalet.add(plinth);

    const boxPos = new THREE.Vector3(sidePos.x, groundY + 2.5, sidePos.z);
    physics.addStaticBox(4.1, 2.8, 3.4, boxPos, chalet.quaternion);
  }

  private placeAlpineVilla(
    road: RoadGenerator,
    terrain: TerrainGenerator,
    assets: AssetManager,
    physics: PhysicsWorld,
    resources: ResourceManager,
  ): void {
    const idx = Math.min(road.samples.length - 1, Math.floor(road.samples.length * 0.18));
    const s = road.samples[idx];
    const sidePos = s.position.clone().addScaledVector(s.right, -(road.roadWidth * 0.5 + 13.0));
    const groundY = terrain.getHeightAt(sidePos.x, sidePos.z);

    const villa = assets.cloneModel('Alpine_Villa');
    villa.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(villa);
    const size = new THREE.Vector3();
    box.getSize(size);
    const scale = 11.5 / Math.max(1, size.x, size.z);
    villa.scale.multiplyScalar(scale);
    villa.updateMatrixWorld(true);
    box.setFromObject(villa);
    const center = new THREE.Vector3();
    box.getCenter(center);

    const wrapper = new THREE.Group();
    villa.position.set(-center.x, -box.min.y, -center.z);
    villa.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    wrapper.add(villa);
    wrapper.position.set(sidePos.x, groundY - 0.25, sidePos.z);
    wrapper.lookAt(s.position.x, groundY - 0.25, s.position.z);

    const plinth = new THREE.Mesh(
      resources.trackGeometry(new THREE.BoxGeometry(12.2, 2.8, 10.5)),
      resources.trackMaterial(new THREE.MeshStandardMaterial({ color: 0x52565e, roughness: 0.94 })),
    );
    plinth.position.set(0, -1.38, 0);
    wrapper.add(plinth);

    resources.trackObject(wrapper);
    this.group.add(wrapper);

    physics.addStaticBox(5.5, 3.0, 4.8, new THREE.Vector3(sidePos.x, groundY + 2.5, sidePos.z), wrapper.quaternion);
  }

  private buildCheckpointGates(road: RoadGenerator, resources: ResourceManager): void {
    const span = road.roadWidth + 2.2;
    const pylonGeo = resources.trackGeometry(new THREE.BoxGeometry(0.28, 5.4, 0.28));
    const crossbarGeo = resources.trackGeometry(new THREE.BoxGeometry(span + 0.35, 0.32, 0.24));
    const beaconGeo = resources.trackGeometry(new THREE.BoxGeometry(0.32, 1.35, 0.32));
    const postMat = resources.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x1d222b, metalness: 0.72, roughness: 0.36 }),
    );

    for (const cp of road.checkpoints) {
      if (cp.index === 0) continue;
      const gateGroup = new THREE.Group();
      gateGroup.position.copy(cp.sample.position);
      gateGroup.lookAt(cp.sample.position.clone().add(cp.sample.tangent));

      const beaconMat = resources.trackMaterial(
        new THREE.MeshStandardMaterial({
          color: 0x1b2b38,
          emissive: 0x2cd4ff,
          emissiveIntensity: 0.35,
          roughness: 0.35,
          metalness: 0.4,
        }),
      );

      const leftPost = new THREE.Mesh(pylonGeo, postMat);
      leftPost.position.set(-span * 0.5, 2.2, 0);
      leftPost.castShadow = true;

      const rightPost = new THREE.Mesh(pylonGeo, postMat);
      rightPost.position.set(span * 0.5, 2.2, 0);
      rightPost.castShadow = true;

      const leftBeacon = new THREE.Mesh(beaconGeo, beaconMat);
      leftBeacon.position.set(-span * 0.5, 3.3, 0);

      const rightBeacon = new THREE.Mesh(beaconGeo, beaconMat);
      rightBeacon.position.set(span * 0.5, 3.3, 0);

      const crossbar = new THREE.Mesh(crossbarGeo, beaconMat);
      crossbar.position.set(0, 4.85, 0);

      gateGroup.add(leftPost, rightPost, leftBeacon, rightBeacon, crossbar);
      gateGroup.visible = false;
      this.group.add(gateGroup);
      this.checkpointGates.push({ group: gateGroup, beaconMaterials: [beaconMat] });
    }
  }

  setCheckpointsVisible(visible: boolean, activeIndex: number): void {
    this.startBannerMat.emissiveIntensity = visible && activeIndex === 0 ? 1.85 : 0.45;
    for (let i = 0; i < this.checkpointGates.length; i++) {
      const gate = this.checkpointGates[i];
      gate.group.visible = visible;
      const cpIdx = i + 1;
      const isActive = cpIdx === activeIndex;
      for (const mat of gate.beaconMaterials) {
        mat.emissive.setHex(isActive ? 0xf5b82e : 0x2cd4ff);
        mat.emissiveIntensity = isActive ? 1.65 : 0.28;
      }
    }
  }
}
