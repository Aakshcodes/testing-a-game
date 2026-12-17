import assert from 'node:assert/strict';
import test from 'node:test';
import RAPIER from '@dimforge/rapier3d-compat';

function createTestVelaGT(world) {
  const chassisBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, 0.48, 0)
      .setLinearDamping(0.04)
      .setAngularDamping(0.32)
      .setCanSleep(false)
      .setCcdEnabled(true),
  );
  const density = 1320 / (1.8 * 0.52 * 4.24);
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.9, 0.26, 2.12).setTranslation(0, 0.08, 0).setDensity(density),
    chassisBody,
  );

  const controller = world.createVehicleController(chassisBody);
  controller.indexUpAxis = 1;
  controller.setIndexForwardAxis = 2;

  const restLen = 0.28;
  const connY = -0.48 + 0.356 + restLen;
  const anchors = [
    { x: -0.853, y: connY, z: 1.35 },
    { x: 0.853, y: connY, z: 1.35 },
    { x: -0.853, y: connY, z: -1.35 },
    { x: 0.853, y: connY, z: -1.35 },
  ];

  for (let i = 0; i < 4; i++) {
    controller.addWheel(anchors[i], { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, restLen, 0.356);
    controller.setWheelSuspensionStiffness(i, 44);
    controller.setWheelSuspensionCompression(i, 4.5);
    controller.setWheelSuspensionRelaxation(i, 4.9);
    controller.setWheelMaxSuspensionTravel(i, 0.24);
    controller.setWheelMaxSuspensionForce(i, 1320 * 34);
    controller.setWheelFrictionSlip(i, i < 2 ? 2.75 : 2.45);
    controller.setWheelSideFrictionStiffness(i, i < 2 ? 1.48 : 1.32);
  }
  return { chassisBody, controller };
}

test('Vela GT 120 Hz Rapier physics: 4 contacts, accel, left/right steer, reverse, and braking', async () => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const FIXED_DT = 1 / 120;
  world.timestep = FIXED_DT;

  const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
  world.createCollider(RAPIER.ColliderDesc.cuboid(400, 0.5, 400).setFriction(1.15), ground);

  const { chassisBody, controller } = createTestVelaGT(world);

  // Settle for 1s (120 ticks)
  for (let s = 0; s < 120; s++) {
    controller.updateVehicle(FIXED_DT);
    world.step();
  }
  for (let i = 0; i < 4; i++) {
    assert.equal(controller.wheelIsInContact(i), true, `Wheel ${i} must contact ground`);
  }

  // Accelerate for 2s (240 ticks)
  for (let s = 0; s < 240; s++) {
    controller.setWheelEngineForce(2, 3200);
    controller.setWheelEngineForce(3, 3200);
    controller.updateVehicle(FIXED_DT);
    world.step();
  }
  const speedAfterAccel = Math.hypot(chassisBody.linvel().x, chassisBody.linvel().z);
  assert.ok(speedAfterAccel > 7.5, `Expected speed > 7.5 m/s after 2s throttle, got ${speedAfterAccel.toFixed(2)}`);

  // Left steer (+steer -> +yaw, +X) then Right steer (-steer -> -yaw, -X)
  const x0 = chassisBody.translation().x;
  for (let s = 0; s < 80; s++) {
    controller.setWheelSteering(0, 0.35);
    controller.setWheelSteering(1, 0.35);
    controller.updateVehicle(FIXED_DT);
    world.step();
  }
  const xLeft = chassisBody.translation().x;
  const yawLeft = chassisBody.angvel().y;
  assert.ok(xLeft > x0 + 0.3 && yawLeft > 0.1, `Left steer should turn +yaw/+X (x=${xLeft.toFixed(2)}, yaw=${yawLeft.toFixed(2)})`);

  for (let s = 0; s < 140; s++) {
    controller.setWheelSteering(0, -0.45);
    controller.setWheelSteering(1, -0.45);
    controller.updateVehicle(FIXED_DT);
    world.step();
  }
  const yawRight = chassisBody.angvel().y;
  assert.ok(yawRight < -0.1, `Right steer should reverse yaw angular velocity (yaw=${yawRight.toFixed(2)})`);

  // Full braking to stop, then reverse (-force)
  for (let s = 0; s < 240; s++) {
    controller.setWheelEngineForce(2, 0);
    controller.setWheelEngineForce(3, 0);
    for (let i = 0; i < 4; i++) controller.setWheelBrake(i, 95);
    controller.setWheelSteering(0, 0);
    controller.setWheelSteering(1, 0);
    controller.updateVehicle(FIXED_DT);
    world.step();
  }
  const stoppedSpeed = Math.hypot(chassisBody.linvel().x, chassisBody.linvel().z);
  assert.ok(stoppedSpeed < 0.8, `Vehicle should brake to near-stop (got ${stoppedSpeed.toFixed(2)} m/s)`);

  for (let i = 0; i < 4; i++) controller.setWheelBrake(i, 0);
  for (let s = 0; s < 180; s++) {
    controller.setWheelEngineForce(2, -1800);
    controller.setWheelEngineForce(3, -1800);
    controller.updateVehicle(FIXED_DT);
    world.step();
  }
  const revSpeed = Math.hypot(chassisBody.linvel().x, chassisBody.linvel().z);
  assert.ok(revSpeed > 2.5, `Reverse force should accelerate backwards (got ${revSpeed.toFixed(2)} m/s)`);

  world.removeVehicleController(controller);
  world.free();
});

test('Mercedes C63 AMG DTM 120 Hz Rapier physics: 4 contacts, accel, steer, braking & reverse', async () => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const FIXED_DT = 1 / 120;
  world.timestep = FIXED_DT;

  const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
  world.createCollider(RAPIER.ColliderDesc.cuboid(400, 0.5, 400).setFriction(1.2), ground);

  const chassisBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, 0.44, 0)
      .setLinearDamping(0.04)
      .setAngularDamping(0.36)
      .setCanSleep(false)
      .setCcdEnabled(true),
  );
  const density = 1120 / (1.94 * 0.5 * 4.56);
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(0.97, 0.25, 2.28).setTranslation(0, 0.12, 0).setDensity(density),
    chassisBody,
  );

  const controller = world.createVehicleController(chassisBody);
  controller.indexUpAxis = 1;
  controller.setIndexForwardAxis = 2;

  const restLen = 0.23;
  const wheelRadius = 0.34;
  const connY = -0.44 + wheelRadius + restLen;
  const anchors = [
    { x: -0.97, y: connY, z: 1.50 },
    { x: 0.97, y: connY, z: 1.50 },
    { x: -0.97, y: connY, z: -1.25 },
    { x: 0.97, y: connY, z: -1.25 },
  ];
  for (let i = 0; i < 4; i++) {
    controller.addWheel(anchors[i], { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, restLen, wheelRadius);
    controller.setWheelSuspensionStiffness(i, 56);
    controller.setWheelSuspensionCompression(i, 5.0);
    controller.setWheelSuspensionRelaxation(i, 5.6);
    controller.setWheelMaxSuspensionTravel(i, 0.24);
    controller.setWheelMaxSuspensionForce(i, 1120 * 38);
    controller.setWheelFrictionSlip(i, i < 2 ? 2.85 : 2.55);
    controller.setWheelSideFrictionStiffness(i, i < 2 ? 1.52 : 1.35);
  }

  for (let s = 0; s < 120; s++) {
    controller.updateVehicle(FIXED_DT);
    world.step();
  }
  for (let i = 0; i < 4; i++) {
    assert.equal(controller.wheelIsInContact(i), true, `Mercedes wheel ${i} must contact ground`);
  }

  for (let s = 0; s < 240; s++) {
    controller.setWheelEngineForce(2, 3950);
    controller.setWheelEngineForce(3, 3950);
    controller.updateVehicle(FIXED_DT);
    world.step();
  }
  const accelSpeed = Math.hypot(chassisBody.linvel().x, chassisBody.linvel().z);
  assert.ok(accelSpeed > 9.5, `Mercedes C63 DTM should exceed 9.5 m/s in 2s (got ${accelSpeed.toFixed(2)})`);

  controller.setWheelSteering(0, 0.34);
  controller.setWheelSteering(1, 0.31);
  for (let s = 0; s < 80; s++) {
    controller.updateVehicle(FIXED_DT);
    world.step();
  }
  assert.ok(chassisBody.angvel().y > 0.1, 'Left Ackermann steering should turn +yaw');

  controller.setWheelEngineForce(2, 0);
  controller.setWheelEngineForce(3, 0);
  controller.setWheelSteering(0, 0);
  controller.setWheelSteering(1, 0);
  for (let i = 0; i < 4; i++) controller.setWheelBrake(i, 115);
  for (let s = 0; s < 240; s++) {
    controller.updateVehicle(FIXED_DT);
    world.step();
  }
  const brakedSpeed = Math.hypot(chassisBody.linvel().x, chassisBody.linvel().z);
  assert.ok(brakedSpeed < 0.8, `Mercedes should brake cleanly to stop (got ${brakedSpeed.toFixed(2)})`);

  for (let i = 0; i < 4; i++) controller.setWheelBrake(i, 0);
  for (let s = 0; s < 160; s++) {
    controller.setWheelEngineForce(2, -2100);
    controller.setWheelEngineForce(3, -2100);
    controller.updateVehicle(FIXED_DT);
    world.step();
  }
  const revSpeed = Math.hypot(chassisBody.linvel().x, chassisBody.linvel().z);
  assert.ok(revSpeed > 2.5, `Mercedes reverse gear should accelerate backwards (got ${revSpeed.toFixed(2)})`);

  world.removeVehicleController(controller);
  world.free();
});
