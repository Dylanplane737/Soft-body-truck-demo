import * as THREE from 'three';

const SPAWN_HEIGHT = 1.08;
const BODY_VISUAL_OFFSET = -1.12;
const CHASSIS_COLLIDER_OFFSET = -0.34;

export class PlayerCar {
  constructor(scene, physics, rapier) {
    this.scene = scene;
    this.physics = physics;
    this.RAPIER = rapier;
    this.accumulator = 0;
    this.engineForce = 115;
    this.brakeForce = 28;
    this.maxSteer = 0.43;
    this.cameraMode = 0;
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.wheelVisuals = [];
    this.frontWheelPivots = [];
    this.createVisual();
    this.createPhysics();
  }

  createVisual() {
    const bodyVisual = new THREE.Group();
    bodyVisual.position.y = BODY_VISUAL_OFFSET; // Lower body over the wheels; chassis remains suspension reference.
    bodyVisual.rotation.y = Math.PI; // Match the visible nose to Rapier's local +X forward axis.
    this.root.add(bodyVisual);

    const paint = new THREE.MeshStandardMaterial({ color: 0x267eb7, metalness: 0.48, roughness: 0.34 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x172b3c, metalness: 0.25, roughness: 0.22 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x12171d, roughness: 0.84 });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xaebbc5, metalness: 0.72, roughness: 0.28 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(4.15, 0.72, 1.88), paint);
    body.position.y = 0.78;
    bodyVisual.add(body);

    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.18, 1.78), paint);
    hood.position.set(-1.36, 1.13, 0);
    bodyVisual.add(hood);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.03, 0.77, 1.57), glass);
    cabin.position.set(0.27, 1.37, 0);
    bodyVisual.add(cabin);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.12, 1.54), paint);
    roof.position.set(0.35, 1.81, 0);
    bodyVisual.add(roof);

    const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.19, 1.9), chrome);
    frontBumper.position.set(-2.1, 0.48, 0);
    bodyVisual.add(frontBumper);
    const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, 1.9), dark);
    rearBumper.position.set(2.1, 0.48, 0);
    bodyVisual.add(rearBumper);

    for (const side of [-1, 1]) {
      const headlamp = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.17, 0.39), new THREE.MeshBasicMaterial({ color: 0xf6efcf }));
      headlamp.position.set(-2.11, 0.94, side * 0.60);
      bodyVisual.add(headlamp);
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.16, 0.34), new THREE.MeshBasicMaterial({ color: 0xd3372d }));
      tail.position.set(2.11, 0.92, side * 0.62);
      bodyVisual.add(tail);
    }

    const tireGeometry = new THREE.CylinderGeometry(0.39, 0.39, 0.28, 22);
    const hubGeometry = new THREE.CylinderGeometry(0.19, 0.19, 0.292, 16);
    for (const x of [-1.34, 1.34]) {
      for (const z of [-0.96, 0.96]) {
        const pivot = new THREE.Group();
        pivot.position.set(x, -0.40, z);
        this.root.add(pivot);
        const tire = new THREE.Mesh(tireGeometry, dark);
        tire.rotation.x = Math.PI / 2;
        pivot.add(tire);
        const hub = new THREE.Mesh(hubGeometry, chrome);
        hub.rotation.x = Math.PI / 2;
        pivot.add(hub);
        this.wheelVisuals.push({ pivot, tire });
        if (x > 0) this.frontWheelPivots.push(pivot);
      }
    }
  }

  createPhysics() {
    const R = this.RAPIER;
    const spawnRotation = { x: 0, y: Math.sin(-Math.PI / 4), z: 0, w: Math.cos(-Math.PI / 4) };
    this.chassis = this.physics.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(0, SPAWN_HEIGHT, 0)
        .setRotation(spawnRotation)
        .setCanSleep(false)
        .setLinearDamping(0.025)
        .setAngularDamping(0.42)
    );
    this.physics.createCollider(
      R.ColliderDesc.cuboid(2.03, 0.43, 0.91)
        .setTranslation(0, CHASSIS_COLLIDER_OFFSET, 0)
        .setDensity(7.5).setFriction(0.75).setRestitution(0.04),
      this.chassis
    );

    this.vehicle = this.physics.createVehicleController(this.chassis);
    // Rapier's default forward axis is local +X: steering wheels must be at +X,
    // and the driven rear axle at -X.
    this.wheelPositions = [
      { x: 1.34, y: -0.40, z: -0.96 },
      { x: 1.34, y: -0.40, z: 0.96 },
      { x: -1.34, y: -0.40, z: -0.96 },
      { x: -1.34, y: -0.40, z: 0.96 }
    ];
    const suspensionDown = { x: 0, y: -1, z: 0 };
    const axle = { x: 0, y: 0, z: 1 }; // Match the wheel mesh axle and Rapier's local +X forward direction.
    for (let i = 0; i < this.wheelPositions.length; i++) {
      this.vehicle.addWheel(this.wheelPositions[i], suspensionDown, axle, 0.28, 0.39);
      this.vehicle.setWheelSuspensionStiffness(i, 32);
      this.vehicle.setWheelSuspensionCompression(i, 4.4);
      this.vehicle.setWheelSuspensionRelaxation(i, 4.8);
      this.vehicle.setWheelMaxSuspensionTravel(i, 0.16);
      this.vehicle.setWheelFrictionSlip(i, 3.6);
      this.vehicle.setWheelSideFrictionStiffness(i, 4.8);
    }
  }

  reset(spawn) {
    const yaw = Number.isFinite(spawn?.yaw) ? spawn.yaw : -Math.PI / 2;
    const rotation = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
    this.chassis.setTranslation({ x: spawn?.x || 0, y: SPAWN_HEIGHT, z: spawn?.z || 0 }, true);
    this.chassis.setRotation(rotation, true);
    this.chassis.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.chassis.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.chassis.resetForces(true);
    this.chassis.resetTorques(true);
    this.accumulator = 0;
  }

  update(delta, input) {
    const dt = Math.min(delta, 0.05);
    this.accumulator += dt;
    const fixed = 1 / 60;
    while (this.accumulator >= fixed) {
      const velocity = this.chassis.linvel();
      const speed = Math.hypot(velocity.x, velocity.z);
      const drive = (input.forward ? 1 : 0) - (input.reverse ? 0.72 : 0);
      const steerInput = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      const steerLimit = this.maxSteer * Math.max(0.44, 1 - speed / 48);
      const currentSteer = this.vehicle.wheelSteering(0) || 0;
      // This car points along local -X, so the right turn needs a negative wheel angle.
      const targetSteer = -steerInput * steerLimit;
      const steer = currentSteer + (targetSteer - currentSteer) * 0.24;

      this.vehicle.setWheelEngineForce(2, drive * this.engineForce);
      this.vehicle.setWheelEngineForce(3, drive * this.engineForce);
      const braking = input.brake ? this.brakeForce : 0;
      for (let i = 0; i < 4; i++) this.vehicle.setWheelBrake(i, braking);
      this.vehicle.setWheelSteering(0, steer);
      this.vehicle.setWheelSteering(1, steer);

      // Rapier's raycast-wheel controller must update BEFORE the rigid-body world step.
      // Exclude dynamic bodies so a wheel ray cannot hit this car's own chassis.
      const filterFlags = this.RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC;
      this.vehicle.updateVehicle(fixed, filterFlags);
      this.physics.step();
      this.accumulator -= fixed;
    }
    this.syncVisuals();
  }

  syncVisuals() {
    const position = this.chassis.translation();
    const rotation = this.chassis.rotation();
    this.root.position.set(position.x, position.y, position.z);
    this.root.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);

    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < this.wheelVisuals.length; i++) {
      const connection = this.vehicle.wheelChassisConnectionPointCs(i);
      const suspension = this.vehicle.wheelSuspensionLength(i) || 0;
      const steer = this.vehicle.wheelSteering(i) || 0;
      const spin = this.vehicle.wheelRotation(i) || 0;
      const axle = this.vehicle.wheelAxleCs(i);
      const pivot = this.wheelVisuals[i].pivot;
      pivot.position.set(connection.x, connection.y - suspension, connection.z);
      const steerQ = new THREE.Quaternion().setFromAxisAngle(up, steer);
      const spinQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(axle.x, axle.y, axle.z), spin);
      pivot.quaternion.copy(steerQ).multiply(spinQ);
    }
  }

  getState() {
    const p = this.chassis.translation();
    const q = this.chassis.rotation();
    const v = this.chassis.linvel();
    const speed = Math.hypot(v.x, v.z);
    return {
      position: new THREE.Vector3(p.x, p.y, p.z),
      rotation: new THREE.Quaternion(q.x, q.y, q.z, q.w),
      speedMph: Math.round(speed * 2.23694),
      signedSpeed: v.x * -Math.cos(0) + v.z * -1
    };
  }
}
