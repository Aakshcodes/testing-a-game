import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { ROAD_STYLES, ROUTE_PRESETS } from '../src/config/routes.ts';
import { DEFAULT_SETTINGS, QUALITY_CONFIG, TIME_ZONE_OPTIONS, WEATHER_OPTIONS } from '../src/config/settings.ts';
import { VEHICLE_ROSTER } from '../src/config/vehicles.ts';
import { EnginePhysics } from '../src/vehicle/EnginePhysics.ts';
import { Transmission } from '../src/vehicle/Transmission.ts';

test('Vehicle, route, road style, and quality registries are valid and unique', () => {
  const vehicleIds = new Set(VEHICLE_ROSTER.map((v) => v.id));
  assert.equal(vehicleIds.size, VEHICLE_ROSTER.length, 'Vehicle IDs must be unique');
  assert.ok(vehicleIds.has('mercedes-c63-dtm'), 'Mercedes C63 AMG DTM must be registered');

  for (const v of VEHICLE_ROSTER) {
    assert.ok(v.massKg > 0, `${v.id} massKg must be positive`);
    assert.ok(v.wheelbase > 0 && v.trackWidth > 0 && v.wheelRadius > 0);
    assert.ok(v.maxEngineForce > 0 && v.maxBrakeForce > 0 && v.maxSpeedKmh > 0);
    assert.ok(v.awdSplitFront >= 0 && v.awdSplitFront <= 1);
  }

  const routeIds = new Set(ROUTE_PRESETS.map((r) => r.id));
  assert.equal(routeIds.size, ROUTE_PRESETS.length, 'Route IDs must be unique');

  for (const r of ROUTE_PRESETS) {
    assert.ok(r.controlPoints.length >= 8, `${r.id} must have >= 8 spline control points`);
    assert.ok(r.gateCount >= 3, `${r.id} must have >= 3 checkpoint gates`);
    const curve = new THREE.CatmullRomCurve3(
      r.controlPoints.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
      r.closedLoop,
      'centripetal',
      0.5,
    );
    assert.ok(curve.getLength() > 1350, `${r.id} spline length must exceed 1350 m`);
  }

  assert.ok(ROAD_STYLES.length >= 4);
  for (const rs of ROAD_STYLES) {
    assert.ok(rs.width >= 6 && rs.gripMultiplier > 0 && rs.gripMultiplier <= 1.2);
  }

  assert.ok(QUALITY_CONFIG.high.dprCap >= QUALITY_CONFIG.adaptive.dprCap);
  assert.ok(QUALITY_CONFIG.adaptive.dprCap >= QUALITY_CONFIG.battery.dprCap);
  assert.ok(QUALITY_CONFIG.high.terrainSegments >= QUALITY_CONFIG.adaptive.terrainSegments);
  assert.ok(QUALITY_CONFIG.adaptive.terrainSegments >= QUALITY_CONFIG.battery.terrainSegments);
  assert.ok(QUALITY_CONFIG.high.textureSize >= QUALITY_CONFIG.battery.textureSize);
  assert.ok(QUALITY_CONFIG.battery.textureSize >= 512, 'Low-end texture floor must remain >= 512px');
  assert.ok(QUALITY_CONFIG.battery.shadowMapSize >= 1024, 'Low-end shadow floor must remain >= 1024px');
  assert.ok(QUALITY_CONFIG.high.shadowRange >= QUALITY_CONFIG.adaptive.shadowRange);
  assert.ok(QUALITY_CONFIG.adaptive.shadowRange >= QUALITY_CONFIG.battery.shadowRange);
  assert.ok(QUALITY_CONFIG.battery.shadowRange > 0);
  assert.equal(DEFAULT_SETTINGS.quality, 'high');
  assert.equal(TIME_ZONE_OPTIONS.length, 6);
  assert.equal(new Set(TIME_ZONE_OPTIONS.map((t) => t.id)).size, 6);
  assert.equal(WEATHER_OPTIONS.length, 6);
  assert.equal(new Set(WEATHER_OPTIONS.map((w) => w.id)).size, 6);
});

test('EnginePhysics torque curve & RPM response behave within physical limits', () => {
  const engine = new EnginePhysics();
  assert.equal(engine.rpm, engine.idleRpm);

  const lowTorque = engine.getTorqueMultiplier(engine.idleRpm);
  const midTorque = engine.getTorqueMultiplier(4800);
  const limiterTorque = engine.getTorqueMultiplier(engine.redlineRpm);

  assert.ok(midTorque > lowTorque, 'Midrange torque should exceed idle torque');
  assert.ok(limiterTorque < midTorque, 'Rev limiter should taper torque at redline');

  for (let i = 0; i < 60; i++) {
    engine.updateRpm(28, 1.58, 1.0, 1 / 120);
  }
  const rpm3rd = engine.rpm;
  assert.ok(rpm3rd > 2000 && rpm3rd <= engine.redlineRpm, `Expected RPM > 2000, got ${rpm3rd.toFixed(0)}`);

  for (let i = 0; i < 60; i++) {
    engine.updateRpm(28, 3.4, 1.0, 1 / 120);
  }
  assert.ok(engine.rpm > rpm3rd && engine.rpm <= engine.redlineRpm);
});

test('Transmission upshifts, downshifts, engages reverse, and resets cleanly', () => {
  const tx = new Transmission();
  assert.equal(tx.displayGear, '1');

  // Upshift at high RPM under throttle
  tx.update(18, 6900, 1.0, 0, 0.5);
  assert.equal(tx.currentGear, 2);

  // Downshift at low RPM
  tx.update(5, 1800, 0.2, 0, 0.5);
  assert.equal(tx.currentGear, 1);

  // Engage reverse when stopped and braking
  tx.update(0.1, 900, 0, 0.8, 0.05);
  assert.equal(tx.displayGear, 'R');
  assert.ok(tx.activeRatio < 0);

  // Reset restores Gear 1
  tx.reset();
  assert.equal(tx.displayGear, '1');
});

test('Mercedes_C63_DTM.glb is compressed and preserves wheel, rotor, caliper, and steering nodes', () => {
  const glbPath = new URL('../public/Models/Mercedes_C63_DTM.glb', import.meta.url);
  const buf = fs.readFileSync(glbPath);
  assert.ok(buf.length < 1.5 * 1024 * 1024, `Expected Mercedes_C63_DTM.glb < 1.5 MB, got ${buf.length}`);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const nodeNames = (gltf.nodes || []).map((n) => n.name || '');

  assert.ok(nodeNames.some((n) => /LOD_A_WHEEL/i.test(n)), 'Must preserve wheel nodes');
  assert.ok(nodeNames.some((n) => /LOD_A_TYRE/i.test(n)), 'Must preserve tyre nodes');
  assert.ok(nodeNames.some((n) => /LOD_A_ROTOR/i.test(n)), 'Must preserve brake rotor nodes');
  assert.ok(nodeNames.some((n) => /BRAKE_CALIPER/i.test(n)), 'Must preserve brake caliper nodes');
  assert.ok(nodeNames.some((n) => /STEERING_WHEEL/i.test(n)), 'Must preserve cockpit steering wheel');
});

test('Compressed city and house GLB packs preserve multi-building meshes under tight size budgets', () => {
  const packs = [
    { file: 'Desert_Houses.glb', maxBytes: 500 * 1024, minMeshes: 12 },
    { file: 'Old_Concrete_Buildings.glb', maxBytes: 1.5 * 1024 * 1024, minMeshes: 9 },
    { file: 'City_Building_Pack.glb', maxBytes: 1.8 * 1024 * 1024, minMeshes: 20 },
  ];

  for (const p of packs) {
    const glbPath = new URL(`../public/Models/${p.file}`, import.meta.url);
    const buf = fs.readFileSync(glbPath);
    assert.ok(buf.length > 0 && buf.length < p.maxBytes, `${p.file} size ${buf.length} exceeds ${p.maxBytes}`);
    const jsonLen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
    assert.ok((gltf.meshes?.length ?? 0) >= p.minMeshes, `${p.file} meshes (${gltf.meshes?.length}) < ${p.minMeshes}`);
  }
});

test('Terrain and sky GLSL hooks match Three.js ShaderLib chunks and seam-free requirements', () => {
  const stdFrag = THREE.ShaderLib.standard.fragmentShader;
  const stdVert = THREE.ShaderLib.standard.vertexShader;
  for (const chunk of [
    '#include <common>',
    '#include <map_fragment>',
    '#include <color_fragment>',
    '#include <roughnessmap_fragment>',
    '#include <normal_fragment_maps>',
  ]) {
    assert.ok(stdFrag.includes(chunk), `THREE.ShaderLib.standard.fragmentShader must contain ${chunk}`);
  }
  assert.ok(stdVert.includes('#include <begin_vertex>'), 'standard vertexShader must contain #include <begin_vertex>');

  const terrainSrc = fs.readFileSync(new URL('../src/environment/TerrainGenerator.ts', import.meta.url), 'utf8');
  assert.ok(terrainSrc.includes('tSampleTriplanar'), 'TerrainGenerator must include triplanar sampling');
  assert.ok(terrainSrc.includes('aRoadDist'), 'TerrainGenerator must provide per-vertex road distance');
  assert.ok(terrainSrc.includes('setAtmosphereState'), 'TerrainGenerator must expose dynamic atmosphere sync');

  const skySrc = fs.readFileSync(new URL('../src/rendering/Sky.ts', import.meta.url), 'utf8');
  assert.ok(!skySrc.includes('atan(dir.z, dir.x)'), 'Sky shader must not use seam-prone atan azimuth');
});
