import * as THREE from 'three';
import { AssetManager, getNetworkProfile } from '../core/AssetManager';
import { ResourceManager } from '../optimization/ResourceManager';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { RoadGenerator } from './RoadGenerator';
import { TerrainGenerator } from './TerrainGenerator';

export class Buildings {
  readonly group = new THREE.Group();
  readonly checkpointArchMeshes: THREE.Mesh[] = [];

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

    this.buildCheckpointArches(road, resources);

    if (getNetworkProfile() !== 'slow') {
      void assets
        .ensureModelLoaded('Alpine_Villa')
        .then(() => {
          if (resources.generation !== worldGen) return;
          this.placeAlpineVilla(road, terrain, assets, physics, resources);
        })
        .catch(() => {});

      void assets
        .ensureModelLoaded('Road_Roller_ARP35')
        .then(() => {
          if (resources.generation !== worldGen) return;
          this.placeRoadsideConstructionProp(road, assets, resources);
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
    const bannerMat = resources.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x14171f,
        emissive: 0xf5b82e,
        emissiveIntensity: 0.45,
        roughness: 0.35,
      }),
    );

    const pillarGeo = resources.trackGeometry(new THREE.BoxGeometry(0.45, 5.8, 0.45));
    const leftPillar = new THREE.Mesh(pillarGeo, pillarMat);
    leftPillar.position.set(-span * 0.5, 2.9, 0);
    leftPillar.castShadow = true;

    const rightPillar = new THREE.Mesh(pillarGeo, pillarMat);
    rightPillar.position.set(span * 0.5, 2.9, 0);
    rightPillar.castShadow = true;

    const beamGeo = resources.trackGeometry(new THREE.BoxGeometry(span + 0.6, 1.05, 0.7));
    const beam = new THREE.Mesh(beamGeo, bannerMat);
    beam.position.set(0, 5.55, 0);
    beam.castShadow = true;

    gantry.add(leftPillar, rightPillar, beam);
    this.group.add(gantry);

    gantry.updateMatrixWorld(true);
    const lpWorld = new THREE.Vector3();
    const rpWorld = new THREE.Vector3();
    leftPillar.getWorldPosition(lpWorld);
    rightPillar.getWorldPosition(rpWorld);
    physics.addStaticBox(0.24, 2.9, 0.24, lpWorld, gantry.quaternion);
    physics.addStaticBox(0.24, 2.9, 0.24, rpWorld, gantry.quaternion);
  }

  private placeVeloraChalet(
    road: RoadGenerator,
    terrain: TerrainGenerator,
    assets: AssetManager,
    physics: PhysicsWorld,
    resources: ResourceManager,
  ): void {
    const s = road.samples[Math.min(road.samples.length - 1, 10)];
    const sidePos = s.position.clone().addScaledVector(s.right, road.roadWidth * 0.5 + 10.2);
    const groundY = terrain.getHeightAt(sidePos.x, sidePos.z);

    const chalet = assets.cloneModel('Chalet');
    chalet.position.set(sidePos.x, groundY - 0.15, sidePos.z);
    chalet.lookAt(s.position.x, groundY - 0.15, s.position.z);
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
    plinth.position.set(0, -1.15, 0);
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
    const sidePos = s.position.clone().addScaledVector(s.right, -(road.roadWidth * 0.5 + 12.5));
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
    plinth.position.set(0, -1.35, 0);
    wrapper.add(plinth);

    resources.trackObject(wrapper);
    this.group.add(wrapper);

    physics.addStaticBox(5.5, 3.0, 4.8, new THREE.Vector3(sidePos.x, groundY + 2.5, sidePos.z), wrapper.quaternion);
  }

  private placeRoadsideConstructionProp(
    road: RoadGenerator,
    assets: AssetManager,
    resources: ResourceManager,
  ): void {
    const s = road.samples[Math.min(road.samples.length - 1, 7)];
    const sidePos = s.position.clone().addScaledVector(s.right, -(road.roadWidth * 0.5 + 3.2));

    const roller = assets.cloneModel('Road_Roller_ARP35');
    roller.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(roller);
    const size = new THREE.Vector3();
    box.getSize(size);
    if (size.x > size.z) {
      roller.rotation.y = Math.PI / 2;
      roller.updateMatrixWorld(true);
      box.setFromObject(roller);
      box.getSize(size);
    }
    const scale = 3.8 / Math.max(0.1, size.z);
    roller.scale.multiplyScalar(scale);
    roller.updateMatrixWorld(true);
    box.setFromObject(roller);
    const center = new THREE.Vector3();
    box.getCenter(center);

    const wrapper = new THREE.Group();
    roller.position.set(-center.x, -box.min.y, -center.z);
    roller.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    wrapper.add(roller);
    wrapper.position.copy(sidePos);
    wrapper.position.y -= 0.15;
    wrapper.lookAt(sidePos.clone().add(s.tangent));
    resources.trackObject(wrapper);
    this.group.add(wrapper);
  }

  private buildCheckpointArches(road: RoadGenerator, resources: ResourceManager): void {
    const archGeo = resources.trackGeometry(new THREE.TorusGeometry(road.roadWidth * 0.68, 0.18, 8, 28, Math.PI));

    for (const cp of road.checkpoints) {
      if (cp.index === 0) continue;
      const mat = resources.trackMaterial(
        new THREE.MeshBasicMaterial({
          color: 0x2cd4ff,
          transparent: true,
          opacity: 0.25,
          side: THREE.DoubleSide,
        }),
      );
      const mesh = new THREE.Mesh(archGeo, mat);
      mesh.position.copy(cp.sample.position);
      mesh.lookAt(cp.sample.position.clone().add(cp.sample.tangent));
      mesh.visible = false;
      this.group.add(mesh);
      this.checkpointArchMeshes.push(mesh);
    }
  }

  setCheckpointsVisible(visible: boolean, activeIndex: number): void {
    for (let i = 0; i < this.checkpointArchMeshes.length; i++) {
      const m = this.checkpointArchMeshes[i];
      m.visible = visible;
      const mat = m.material as THREE.MeshBasicMaterial;
      const cpIdx = i + 1;
      if (cpIdx === activeIndex) {
        mat.color.setHex(0xf5b82e);
        mat.opacity = 0.85;
      } else {
        mat.color.setHex(0x2cd4ff);
        mat.opacity = 0.18;
      }
    }
  }
}
