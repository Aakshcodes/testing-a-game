import * as THREE from 'three';
import { AnyModelName, AssetManager, BuildingArchetype, getNetworkProfile } from '../core/AssetManager';
import { ResourceManager } from '../optimization/ResourceManager';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { RoadGenerator } from './RoadGenerator';
import { TerrainGenerator } from './TerrainGenerator';

interface CheckpointGateVisual {
  group: THREE.Group;
  beaconMaterials: THREE.MeshStandardMaterial[];
}

interface BirdFlight {
  radius: number;
  speed: number;
  phase: number;
  baseY: number;
  centerX: number;
  centerZ: number;
  wingPhase: number;
}

export class Buildings {
  readonly group = new THREE.Group();
  readonly checkpointGates: CheckpointGateVisual[] = [];
  private startBannerMat!: THREE.MeshStandardMaterial;
  private birdMesh: THREE.InstancedMesh | null = null;
  private birdFlights: BirdFlight[] = [];
  private birdDummy = new THREE.Object3D();

  constructor(
    road: RoadGenerator,
    terrain: TerrainGenerator,
    assets: AssetManager,
    physics: PhysicsWorld,
    resources: ResourceManager,
  ) {
    this.group.name = 'BuildingsAndLandmarks';

    this.buildStartGantry(road, physics, resources);
    this.buildCheckpointGates(road, resources);
    this.buildLakeOverlookPier(road, terrain, resources);
    this.buildAmbientBirds(road, resources);

    const worldGen = resources.generation;

    const placeOrStream = (name: AnyModelName, fn: () => void) => {
      if (assets.hasModel(name)) {
        fn();
        return;
      }
      void assets
        .ensureModelLoaded(name)
        .then(() => {
          if (resources.generation !== worldGen) return;
          fn();
        })
        .catch(() => {});
    };

    placeOrStream('Chalet', () => this.placeVeloraChalet(road, terrain, assets, physics, resources));
    placeOrStream('Desert_Houses', () => this.placeDesertSettlementHouses(road, terrain, assets, physics, resources));

    if (getNetworkProfile() !== 'slow') {
      placeOrStream('Alpine_Villa', () => this.placeAlpineVilla(road, terrain, assets, physics, resources));
      placeOrStream('Old_Concrete_Buildings', () =>
        this.placeConcreteCityDistrict(road, terrain, assets, physics, resources),
      );
      placeOrStream('City_Building_Pack', () =>
        this.placeCitySkylineBlocks(road, terrain, assets, physics, resources),
      );
      placeOrStream('Road_Roller', () => this.placeRoadWorksBay(road, terrain, assets, physics, resources));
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

  private sampleGroundFootprint(
    terrain: TerrainGenerator,
    x: number,
    z: number,
    radius: number,
  ): { centerH: number; minH: number; maxH: number; roadDist: number } {
    const center = terrain.sampleHeightAndRoadDist(x, z);
    const h1 = terrain.sampleHeightAndRoadDist(x + radius, z).height;
    const h2 = terrain.sampleHeightAndRoadDist(x - radius, z).height;
    const h3 = terrain.sampleHeightAndRoadDist(x, z + radius).height;
    const h4 = terrain.sampleHeightAndRoadDist(x, z - radius).height;
    return {
      centerH: center.height,
      minH: Math.min(center.height, h1, h2, h3, h4),
      maxH: Math.max(center.height, h1, h2, h3, h4),
      roadDist: center.roadDist,
    };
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
    const sidePos = s.position.clone().addScaledVector(s.right, -(road.roadWidth * 0.5 + 13.5));
    const fp = this.sampleGroundFootprint(terrain, sidePos.x, sidePos.z, 4.5);
    if (fp.roadDist < road.roadWidth * 0.5 + 8.0) return;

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
    wrapper.position.set(sidePos.x, fp.minH - 0.15, sidePos.z);
    wrapper.lookAt(s.position.x, fp.minH - 0.15, s.position.z);

    const plinth = new THREE.Mesh(
      resources.trackGeometry(new THREE.BoxGeometry(12.2, 3.2, 10.5)),
      resources.trackMaterial(new THREE.MeshStandardMaterial({ color: 0x52565e, roughness: 0.94 })),
    );
    plinth.position.set(0, -1.58, 0);
    plinth.receiveShadow = true;
    wrapper.add(plinth);

    resources.trackObject(wrapper);
    this.group.add(wrapper);

    physics.addStaticBox(5.5, 3.0, 4.8, new THREE.Vector3(sidePos.x, fp.minH + 2.5, sidePos.z), wrapper.quaternion);
  }

  private placeArchetypeInstances(
    archetypes: BuildingArchetype[],
    placements: { archetypeIndex: number; pos: THREE.Vector3; lookTarget: THREE.Vector3; scale: number }[],
    physics: PhysicsWorld,
    resources: ResourceManager,
    withPlinth: boolean,
  ): void {
    if (archetypes.length === 0 || placements.length === 0) return;

    const perArchetype = new Map<number, THREE.Matrix4[]>();
    const plinthMatrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();

    for (const p of placements) {
      const arch = archetypes[p.archetypeIndex % archetypes.length];
      dummy.position.copy(p.pos);
      dummy.lookAt(p.lookTarget.x, p.pos.y, p.lookTarget.z);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();

      const arr = perArchetype.get(p.archetypeIndex % archetypes.length) ?? [];
      arr.push(dummy.matrix.clone());
      perArchetype.set(p.archetypeIndex % archetypes.length, arr);

      if (withPlinth) {
        const pw = Math.max(4.5, arch.size.x * p.scale * 1.06);
        const pd = Math.max(4.5, arch.size.z * p.scale * 1.06);
        dummy.position.set(p.pos.x, p.pos.y - 2.95, p.pos.z);
        dummy.scale.set(pw, 6.0, pd);
        dummy.updateMatrix();
        plinthMatrices.push(dummy.matrix.clone());
      }

      // Add static physics box for close roadside buildings
      const hx = Math.max(1.8, arch.size.x * p.scale * 0.46);
      const hy = Math.max(2.0, arch.size.y * p.scale * 0.5);
      const hz = Math.max(1.8, arch.size.z * p.scale * 0.46);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      physics.addStaticBox(
        hx,
        hy,
        hz,
        new THREE.Vector3(p.pos.x, p.pos.y + hy - 0.1, p.pos.z),
        dummy.quaternion,
      );
    }

    for (const [archIdx, matrices] of perArchetype.entries()) {
      const arch = archetypes[archIdx];
      for (const part of arch.parts) {
        const inst = new THREE.InstancedMesh(part.geometry, part.material, matrices.length);
        inst.castShadow = part.castShadow;
        inst.receiveShadow = part.receiveShadow;
        inst.frustumCulled = true;
        for (let i = 0; i < matrices.length; i++) {
          inst.setMatrixAt(i, matrices[i]);
        }
        inst.instanceMatrix.needsUpdate = true;
        inst.computeBoundingSphere();
        this.group.add(inst);
      }
    }

    if (plinthMatrices.length > 0) {
      const plinthGeo = resources.trackGeometry(new THREE.BoxGeometry(1, 1, 1));
      const plinthMat = resources.trackMaterial(
        new THREE.MeshStandardMaterial({ color: 0x4c5159, roughness: 0.94, metalness: 0.04 }),
      );
      const plinthInst = new THREE.InstancedMesh(plinthGeo, plinthMat, plinthMatrices.length);
      plinthInst.receiveShadow = true;
      plinthInst.castShadow = false;
      for (let i = 0; i < plinthMatrices.length; i++) {
        plinthInst.setMatrixAt(i, plinthMatrices[i]);
      }
      plinthInst.instanceMatrix.needsUpdate = true;
      plinthInst.computeBoundingSphere();
      this.group.add(plinthInst);
    }
  }

  private placeDesertSettlementHouses(
    road: RoadGenerator,
    terrain: TerrainGenerator,
    assets: AssetManager,
    physics: PhysicsWorld,
    resources: ResourceManager,
  ): void {
    const archetypes = assets.extractBuildingArchetypes('Desert_Houses', resources, 'per-node', [4.8, 7.6]);
    if (archetypes.length === 0) return;

    const placements: { archetypeIndex: number; pos: THREE.Vector3; lookTarget: THREE.Vector3; scale: number }[] = [];
    const n = road.samples.length;
    const minDist = road.roadWidth * 0.5 + 9.5;
    let seedIdx = 0;

    // Group modest cottages into mountain & lakeside hamlets along shoulders
    for (let i = 8; i < n - 6; i += 14) {
      const s = road.samples[i];
      const side = seedIdx % 2 === 0 ? 1 : -1;
      const lat = side * (minDist + 2.5 + (seedIdx % 4) * 2.5);
      const x = s.position.x + s.right.x * lat;
      const z = s.position.z + s.right.z * lat;

      const fp = this.sampleGroundFootprint(terrain, x, z, 3.6);
      if (fp.roadDist < minDist || fp.minH < road.waterLevel + 1.0 || fp.maxH - fp.minH > 4.8) {
        seedIdx++;
        continue;
      }
      if (Math.hypot(x - road.lakeCenter.x, z - road.lakeCenter.z) < 76) {
        seedIdx++;
        continue;
      }

      placements.push({
        archetypeIndex: seedIdx % archetypes.length,
        pos: new THREE.Vector3(x, fp.centerH - 0.15, z),
        lookTarget: s.position.clone(),
        scale: 0.96 + (seedIdx % 3) * 0.1,
      });
      seedIdx++;
      if (placements.length >= 26) break;
    }

    this.placeArchetypeInstances(archetypes, placements, physics, resources, true);
  }

  private placeConcreteCityDistrict(
    road: RoadGenerator,
    terrain: TerrainGenerator,
    assets: AssetManager,
    physics: PhysicsWorld,
    resources: ResourceManager,
  ): void {
    const archetypes = assets.extractBuildingArchetypes('Old_Concrete_Buildings', resources, 'by-prefix', [11.5, 17.5]);
    if (archetypes.length === 0) return;

    const placements: { archetypeIndex: number; pos: THREE.Vector3; lookTarget: THREE.Vector3; scale: number }[] = [];
    const n = road.samples.length;
    const minDist = road.roadWidth * 0.5 + 11.5;
    let count = 0;

    // Place concrete multi-story blocks in low/moderate valley corridors & urban stretches
    for (let i = 5; i < n - 8; i += 14) {
      const s = road.samples[i];
      if (Math.abs(s.curvature) > 0.32 || s.position.y > 28) continue;

      for (const side of [-1, 1] as const) {
        if (i === 14 && side === 1) continue; // Keep Velora Chalet spot clear
        const lat = side * (minDist + ((count + i) % 3) * 2.2);
        const x = s.position.x + s.right.x * lat;
        const z = s.position.z + s.right.z * lat;

        const fp = this.sampleGroundFootprint(terrain, x, z, 5.0);
        if (fp.roadDist < minDist || fp.minH < road.waterLevel + 1.0 || fp.maxH - fp.minH > 6.2) {
          continue;
        }
        if (Math.hypot(x - road.lakeCenter.x, z - road.lakeCenter.z) < 82) continue;

        placements.push({
          archetypeIndex: count % archetypes.length,
          pos: new THREE.Vector3(x, fp.centerH - 0.25, z),
          lookTarget: s.position.clone(),
          scale: 0.95 + (count % 3) * 0.08,
        });
        count++;
        if (placements.length >= 18) break;
      }
      if (placements.length >= 18) break;
    }

    this.placeArchetypeInstances(archetypes, placements, physics, resources, true);
  }

  private placeCitySkylineBlocks(
    road: RoadGenerator,
    terrain: TerrainGenerator,
    assets: AssetManager,
    physics: PhysicsWorld,
    resources: ResourceManager,
  ): void {
    const archetypes = assets.extractBuildingArchetypes('City_Building_Pack', resources, 'spatial-cluster', [10.0, 21.0]);
    if (archetypes.length === 0) return;

    const placements: { archetypeIndex: number; pos: THREE.Vector3; lookTarget: THREE.Vector3; scale: number }[] = [];
    const n = road.samples.length;
    const isCityBias = road.roadStyle === 'avenue' || road.totalLength > 2050;
    const step = isCityBias ? 10 : 18;
    const maxBuildings = isCityBias ? 28 : 16;
    const minDist = road.roadWidth * 0.5 + 12.0;
    let idxCounter = 0;

    for (let i = 7; i < n - 8; i += step) {
      const s = road.samples[i];
      if (s.position.y > 26 || Math.abs(s.curvature) > 0.3) continue;

      const side = idxCounter % 2 === 0 ? -1 : 1;
      const lat = side * (minDist + 2.0 + (idxCounter % 3) * 2.8);
      const x = s.position.x + s.right.x * lat;
      const z = s.position.z + s.right.z * lat;

      const fp = this.sampleGroundFootprint(terrain, x, z, 4.8);
      if (fp.roadDist < minDist || fp.minH < road.waterLevel + 1.0 || fp.maxH - fp.minH > 6.4) {
        idxCounter++;
        continue;
      }
      if (Math.hypot(x - road.lakeCenter.x, z - road.lakeCenter.z) < 86) {
        idxCounter++;
        continue;
      }

      placements.push({
        archetypeIndex: idxCounter % archetypes.length,
        pos: new THREE.Vector3(x, fp.centerH - 0.3, z),
        lookTarget: s.position.clone(),
        scale: 0.92 + (idxCounter % 4) * 0.08,
      });
      idxCounter++;
      if (placements.length >= maxBuildings) break;
    }

    this.placeArchetypeInstances(archetypes, placements, physics, resources, true);
  }

  private placeRoadWorksBay(
    road: RoadGenerator,
    terrain: TerrainGenerator,
    assets: AssetManager,
    physics: PhysicsWorld,
    resources: ResourceManager,
  ): void {
    const idx = Math.min(road.samples.length - 1, Math.floor(road.samples.length * 0.08));
    const s = road.samples[idx];
    const sidePos = s.position.clone().addScaledVector(s.right, -(road.roadWidth * 0.5 + 5.8));
    const fp = this.sampleGroundFootprint(terrain, sidePos.x, sidePos.z, 2.2);
    if (fp.roadDist < road.roadWidth * 0.5 + 4.2 || fp.maxH - fp.minH > 1.8) return;

    const roller = assets.cloneModel('Road_Roller');
    roller.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(roller);
    const size = new THREE.Vector3();
    box.getSize(size);
    const scale = 4.6 / Math.max(0.1, size.z, size.x);
    roller.scale.multiplyScalar(scale);
    roller.updateMatrixWorld(true);
    box.setFromObject(roller);
    const center = new THREE.Vector3();
    box.getCenter(center);

    const bay = new THREE.Group();
    roller.position.set(-center.x, -box.min.y, -center.z);
    roller.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    bay.add(roller);
    bay.position.set(sidePos.x, fp.minH + 0.05, sidePos.z);
    bay.lookAt(sidePos.clone().add(s.tangent));
    resources.trackObject(bay);
    this.group.add(bay);

    physics.addStaticBox(1.2, 1.3, 2.2, new THREE.Vector3(sidePos.x, fp.minH + 1.3, sidePos.z), bay.quaternion);
  }

  private buildLakeOverlookPier(road: RoadGenerator, terrain: TerrainGenerator, resources: ResourceManager): void {
    const shoreAngle = 0.45;
    const dockDist = 86;
    const x = road.lakeCenter.x + Math.cos(shoreAngle) * dockDist;
    const z = road.lakeCenter.z + Math.sin(shoreAngle) * dockDist;
    const shoreH = terrain.getHeightAt(x, z);
    const deckY = Math.max(road.waterLevel + 0.48, shoreH + 0.15);

    const woodMat = resources.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x6f4e37, roughness: 0.88, metalness: 0.04 }),
    );
    const lanternMat = resources.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xffe4a8,
        emissive: 0xffb347,
        emissiveIntensity: 1.4,
        roughness: 0.3,
      }),
    );

    const pier = new THREE.Group();
    pier.position.set(x, deckY, z);
    pier.lookAt(road.lakeCenter.x, deckY, road.lakeCenter.z);

    const deck = new THREE.Mesh(resources.trackGeometry(new THREE.BoxGeometry(3.8, 0.24, 11.0)), woodMat);
    deck.position.set(0, 0, 4.5);
    deck.castShadow = true;
    deck.receiveShadow = true;
    pier.add(deck);

    const postGeo = resources.trackGeometry(new THREE.CylinderGeometry(0.14, 0.16, 3.2, 8));
    for (const px of [-1.6, 1.6]) {
      for (const pz of [0.5, 4.5, 8.8]) {
        const post = new THREE.Mesh(postGeo, woodMat);
        post.position.set(px, -1.2, pz);
        post.castShadow = true;
        pier.add(post);
      }
    }

    const lantern = new THREE.Mesh(resources.trackGeometry(new THREE.BoxGeometry(0.32, 0.42, 0.32)), lanternMat);
    lantern.position.set(-1.6, 0.6, 8.8);
    pier.add(lantern);

    this.group.add(pier);
  }

  private buildAmbientBirds(road: RoadGenerator, resources: ResourceManager): void {
    // Minimal V-wing bird mesh (4 triangles = 12 verts) rendered in 1 InstancedMesh draw call
    const verts = new Float32Array([
      0, 0, 0.25, -0.7, 0.16, -0.1, 0, 0, -0.18,
      0, 0, 0.25, 0, 0, -0.18, 0.7, 0.16, -0.1,
    ]);
    const geo = resources.trackGeometry(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    geo.computeVertexNormals();

    const mat = resources.trackMaterial(
      new THREE.MeshBasicMaterial({ color: 0x1d232b, side: THREE.DoubleSide }),
    );
    const birdCount = 14;
    this.birdMesh = new THREE.InstancedMesh(geo, mat, birdCount);
    this.birdMesh.frustumCulled = false;
    this.birdMesh.castShadow = false;
    this.group.add(this.birdMesh);

    this.birdFlights = [];
    for (let i = 0; i < birdCount; i++) {
      this.birdFlights.push({
        radius: 55 + (i % 5) * 28,
        speed: 0.11 + (i % 4) * 0.03,
        phase: (i / birdCount) * Math.PI * 2,
        baseY: 36 + (i % 6) * 7.5,
        centerX: road.lakeCenter.x + ((i % 3) - 1) * 85,
        centerZ: road.lakeCenter.z + ((Math.floor(i / 3) % 3) - 1) * 95,
        wingPhase: i * 1.3,
      });
    }
    this.update(0);
  }

  update(time: number): void {
    if (!this.birdMesh) return;
    for (let i = 0; i < this.birdFlights.length; i++) {
      const f = this.birdFlights[i];
      const angle = f.phase + time * f.speed;
      const bx = f.centerX + Math.cos(angle) * f.radius;
      const bz = f.centerZ + Math.sin(angle) * f.radius;
      const by = f.baseY + Math.sin(time * 0.9 + f.wingPhase) * 2.2;
      const flap = 0.65 + Math.sin(time * 7.5 + f.wingPhase) * 0.55;

      this.birdDummy.position.set(bx, by, bz);
      this.birdDummy.rotation.set(0, -angle, Math.sin(time * 0.6 + f.phase) * 0.14);
      this.birdDummy.scale.set(1.1, flap, 1.1);
      this.birdDummy.updateMatrix();
      this.birdMesh.setMatrixAt(i, this.birdDummy.matrix);
    }
    this.birdMesh.instanceMatrix.needsUpdate = true;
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
