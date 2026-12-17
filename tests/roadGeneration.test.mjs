import assert from 'node:assert/strict';
import test from 'node:test';
import { createNoise2D } from 'simplex-noise';
import * as THREE from 'three';

function verifySplineRoad(controlPoints, closedLoop, minLength) {
  const curve = new THREE.CatmullRomCurve3(controlPoints, closedLoop, 'centripetal', 0.5);
  const totalLength = curve.getLength();
  assert.ok(totalLength > minLength, `Track length (${totalLength.toFixed(1)}m) must exceed ${minLength}m`);

  const sampleCount = Math.max(240, Math.round(totalLength / 4));
  const pts = curve.getSpacedPoints(sampleCount);
  if (closedLoop) pts.pop();

  const worldUp = new THREE.Vector3(0, 1, 0);
  const roadWidth = 8.0;
  const samples = pts.map((curr, i) => {
    const prevIdx = closedLoop ? (i - 1 + pts.length) % pts.length : Math.max(0, i - 1);
    const nextIdx = closedLoop ? (i + 1) % pts.length : Math.min(pts.length - 1, i + 1);
    const tangent = new THREE.Vector3().subVectors(pts[nextIdx], pts[prevIdx]).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, worldUp).normalize();
    return { position: curr, tangent, right };
  });

  if (closedLoop) {
    const seamGap = samples[0].position.distanceTo(samples[samples.length - 1].position);
    const avgSeg = totalLength / sampleCount;
    assert.ok(Math.abs(seamGap - avgSeg) < 1.5, 'Closed circuit loop seam spacing matches segment step');
  }

  const n = samples.length;
  const segCount = closedLoop ? n : n - 1;
  const cols = 3;
  const positions = new Float32Array((segCount + 1) * cols * 3);
  const indices = [];

  for (let i = 0; i <= segCount; i++) {
    const s = samples[closedLoop ? i % n : Math.min(i, n - 1)];
    for (let c = 0; c < cols; c++) {
      const lateral = (c / (cols - 1) - 0.5) * roadWidth;
      const vIdx = i * cols + c;
      positions[vIdx * 3] = s.position.x + s.right.x * lateral;
      positions[vIdx * 3 + 1] = s.position.y + s.right.y * lateral;
      positions[vIdx * 3 + 2] = s.position.z + s.right.z * lateral;
    }
    if (i < segCount) {
      const r0 = i * cols;
      const r1 = (i + 1) * cols;
      for (let c = 0; c < cols - 1; c++) {
        indices.push(r0 + c, r0 + c + 1, r1 + c);
        indices.push(r0 + c + 1, r1 + c + 1, r1 + c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const posAttr = geo.getAttribute('position');
  const normAttr = geo.getAttribute('normal');
  for (let i = 0; i < posAttr.count; i++) {
    assert.ok(Number.isFinite(posAttr.getX(i)) && Number.isFinite(posAttr.getY(i)) && Number.isFinite(posAttr.getZ(i)));
    assert.ok(normAttr.getY(i) > 0.85, `Road normal must point +Y (got ${normAttr.getY(i).toFixed(3)})`);
  }
  geo.dispose();
}

test('Velora 2 km closed alpine circuit & Altavia 1.5 km climb spline geometry', () => {
  verifySplineRoad(
    [
      new THREE.Vector3(0, 4, 0),
      new THREE.Vector3(0, 4.2, -95),
      new THREE.Vector3(38, 6, -185),
      new THREE.Vector3(125, 11.5, -245),
      new THREE.Vector3(235, 22, -210),
      new THREE.Vector3(295, 34, -110),
      new THREE.Vector3(245, 42, -15),
      new THREE.Vector3(315, 49, 75),
      new THREE.Vector3(260, 46, 175),
      new THREE.Vector3(145, 36, 215),
      new THREE.Vector3(45, 27, 165),
      new THREE.Vector3(-45, 22, 220),
      new THREE.Vector3(-155, 29, 195),
      new THREE.Vector3(-230, 24, 95),
      new THREE.Vector3(-185, 15, 10),
      new THREE.Vector3(-235, 11, -85),
      new THREE.Vector3(-140, 6.5, -135),
      new THREE.Vector3(-60, 4.8, -75),
      new THREE.Vector3(-12, 4, 60),
    ],
    true,
    1700,
  );

  verifySplineRoad(
    [
      new THREE.Vector3(0, 4, 30),
      new THREE.Vector3(0, 4.4, -85),
      new THREE.Vector3(52, 9, -185),
      new THREE.Vector3(165, 18, -245),
      new THREE.Vector3(275, 29, -195),
      new THREE.Vector3(315, 39, -80),
      new THREE.Vector3(235, 46, 20),
      new THREE.Vector3(305, 39, 125),
      new THREE.Vector3(250, 48, 235),
      new THREE.Vector3(135, 57, 285),
      new THREE.Vector3(15, 65, 245),
      new THREE.Vector3(-95, 72, 290),
    ],
    false,
    1350,
  );

  verifySplineRoad(
    [
      new THREE.Vector3(0, 4.0, 55),
      new THREE.Vector3(0, 4.0, -70),
      new THREE.Vector3(34, 5.2, -175),
      new THREE.Vector3(145, 9.0, -260),
      new THREE.Vector3(285, 11.0, -220),
      new THREE.Vector3(335, 11.0, -80),
      new THREE.Vector3(335, 11.5, 75),
      new THREE.Vector3(285, 14.0, 215),
      new THREE.Vector3(145, 18.0, 275),
      new THREE.Vector3(10, 15.5, 235),
      new THREE.Vector3(-135, 21.0, 265),
      new THREE.Vector3(-245, 19.0, 155),
      new THREE.Vector3(-255, 12.0, -10),
      new THREE.Vector3(-170, 7.5, -120),
      new THREE.Vector3(-75, 5.0, -68),
      new THREE.Vector3(-18, 4.2, 65),
    ],
    true,
    2100,
  );

  const noise2D = createNoise2D(() => 0.42);
  assert.ok(Number.isFinite(noise2D(0.15, -0.3) * 15));
});
