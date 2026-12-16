import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { CityWorld } from './city-world-v100.js?v=0.10.1';
import { PlayerCar } from './vehicle.js?v=0.10.1';
import { TrafficSystem } from './traffic.js';

const BUILD_VERSION = '0.10.1';
const DEFAULT_LOCATION = {
  lat: '37.0299',
  lon: '-76.3452',
  display_name: 'Hampton, Virginia'
};
const $ = id => document.getElementById(id);
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.1));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xaac5d8);
scene.fog = new THREE.Fog(0xaac5d8, 520, 2100);
const camera = new THREE.PerspectiveCamera(66, window.innerWidth / window.innerHeight, 0.1, 4200);
camera.position.set(0, 5, 12);
scene.add(new THREE.HemisphereLight(0xe5f3ff, 0x526247, 1.12));
const sunlight = new THREE.DirectionalLight(0xfff0d8, 2.35);
const sunOffset = new THREE.Vector3(-240, 420, 190);
sunlight.position.copy(sunOffset);
sunlight.castShadow = true;
sunlight.shadow.mapSize.set(1024, 1024);
sunlight.shadow.camera.left = -620;
sunlight.shadow.camera.right = 620;
sunlight.shadow.camera.top = 620;
sunlight.shadow.camera.bottom = -620;
sunlight.shadow.camera.near = 0.5;
sunlight.shadow.camera.far = 1450;
sunlight.shadow.camera.updateProjectionMatrix();
sunlight.shadow.bias = -0.00012;
sunlight.shadow.normalBias = 0.035;
sunlight.shadow.radius = 3;
scene.add(sunlight);
scene.add(sunlight.target);

const keys = Object.create(null);
const input = { forward: false, reverse: false, left: false, right: false, brake: false };
let rapier, physics, city, car, traffic, loading = false, worldReady = false, lastSpawn = null;
let cameraMode = 0;
let onFoot = false;
let pedestrianBody = null;
let pedestrianVisual = null;
let pedestrianYaw = 0;
let footAccumulator = 0;
let lastTrafficSync = 0;
let locationMap = null;
let mapMarker = null;
let selectedMapPoint = null;
let toastTimer = null;
let previousTime = 0;

function getCityCenter() {
  const origin = city && city.origin;
  if (!origin || origin.lat === null || origin.lat === undefined ||
    origin.lon === null || origin.lon === undefined) return null;
  const lat = Number(origin.lat);
  const lon = Number(origin.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) ||
    lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return [lat, lon];
}

function setWorldStatus(title, detail) {
  $('world-title').textContent = title;
  $('world-detail').textContent = detail;
}
function showLoading(title, message) {
  $('loading-title').textContent = title;
  $('loading-message').textContent = message;
  $('retry-load').classList.add('hidden');
  $('load-debug').classList.add('hidden');
  $('loading').classList.remove('hidden');
  $('load-city').disabled = true;
}
function hideLoading() {
  $('loading').classList.add('hidden');
  $('load-city').disabled = false;
}
function showError(message, error = null) {
  $('loading-title').textContent = 'Could not load that city';
  $('loading-message').textContent = message;
  const report = city && city.lastLoadError ? city.lastLoadError : null;
  const phase = report ? report.phase : (city && city.loadPhase ? city.loadPhase : 'Unknown');
  const stack = error && error.stack ? String(error.stack) :
    (report && report.stack ? report.stack : 'No JavaScript stack was available.');
  $('load-debug-text').textContent = [
    'Dylan.Earth build: ' + BUILD_VERSION,
    'Load stage: ' + phase,
    'Error: ' + (error && error.name ? error.name : (report ? report.name : 'Error')),
    'Message: ' + (error && error.message ? error.message : String(error)),
    '',
    stack
  ].join('\n');
  $('load-debug').classList.remove('hidden');
  $('retry-load').classList.remove('hidden');
  $('load-city').disabled = false;
}
function toast(message) {
  const element = $('toast');
  element.textContent = message;
  element.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('show'), 2300);
}
function updateInput() {
  input.forward = !!(keys.KeyW || keys.ArrowUp);
  input.reverse = !!(keys.KeyS || keys.ArrowDown);
  input.left = !!(keys.KeyA || keys.ArrowLeft);
  input.right = !!(keys.KeyD || keys.ArrowRight);
  input.brake = !!keys.Space;
}
function setCameraLabel() {
  $('camera-mode').innerHTML = 'CAMERA <b>' + ['CHASE', 'HOOD', 'HIGH'][cameraMode] + '</b>';
}
function updateHUD() {
  if (onFoot) {
    $('speed').textContent = '0';
    $('gear').textContent = 'W';
    $('drive-mode').textContent = 'ON FOOT';
    return;
  }
  if (!car) return;
  const state = car.getState();
  $('speed').textContent = state.speedMph;
  const reverse = input.reverse && !input.forward;
  $('gear').textContent = reverse ? 'R' : (state.speedMph < 1 && !input.forward ? 'P' : 'D');
  $('drive-mode').textContent = reverse ? 'REVERSE' : (state.speedMph < 1 && !input.forward ? 'IDLE' : 'DRIVE');
}

function createPedestrianVisual() {
  pedestrianVisual = new THREE.Group();
  const shirt = new THREE.MeshStandardMaterial({ color: 0x315f86, roughness: 0.88 });
  const pants = new THREE.MeshStandardMaterial({ color: 0x26333d, roughness: 0.92 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xc39170, roughness: 0.9 });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.29, 0.72, 4, 8), shirt);
  torso.position.y = 1.03;
  pedestrianVisual.add(torso);
  const legs = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.52, 0.28), pants);
  legs.position.y = 0.43;
  pedestrianVisual.add(legs);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.23, 12, 9), skin);
  head.position.y = 1.72;
  pedestrianVisual.add(head);
  pedestrianVisual.visible = false;
  scene.add(pedestrianVisual);
}

function startWalking(spawn, yaw) {
  if (!pedestrianVisual) createPedestrianVisual();
  pedestrianYaw = Number.isFinite(yaw) ? yaw : 0;
  const descriptor = RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(spawn.x, 0.79, spawn.z)
    .setLinearDamping(3.4)
    .setAngularDamping(8)
    .setCanSleep(false)
    .setEnabledRotations(false, false, false);
  pedestrianBody = physics.createRigidBody(descriptor);
  physics.createCollider(
    RAPIER.ColliderDesc.capsule(0.48, 0.28).setDensity(1.2).setFriction(0.85).setRestitution(0),
    pedestrianBody
  );
  pedestrianVisual.visible = true;
  pedestrianVisual.position.set(spawn.x, 0.02, spawn.z);
  pedestrianVisual.rotation.y = pedestrianYaw;
  onFoot = true;
  footAccumulator = 0;
}

function stopWalking() {
  if (pedestrianBody) {
    try { physics.removeRigidBody(pedestrianBody); } catch (error) {
      console.warn('Could not remove the pedestrian physics body:', error);
    }
  }
  pedestrianBody = null;
  if (pedestrianVisual) pedestrianVisual.visible = false;
  onFoot = false;
  footAccumulator = 0;
  if (document.pointerLockElement === canvas) document.exitPointerLock?.();
}

function leaveVehicle() {
  if (!worldReady || !car || onFoot) return;
  const state = car.getState();
  if (state.speedMph > 4) {
    toast('Slow down before getting out.');
    return;
  }
  car.chassis.setLinvel({ x: 0, y: 0, z: 0 }, true);
  car.chassis.setAngvel({ x: 0, y: 0, z: 0 }, true);
  const forward = new THREE.Vector3(1, 0, 0).applyQuaternion(state.rotation);
  const side = new THREE.Vector3(0, 0, 2.55).applyQuaternion(state.rotation);
  startWalking(
    { x: state.position.x + side.x, z: state.position.z + side.z },
    Math.atan2(-forward.z, forward.x)
  );
  toast('On foot. Press E beside a vehicle to get in.');
}

function enterNearbyVehicle() {
  if (!onFoot || !pedestrianBody || !traffic) return;
  const p = pedestrianBody.translation();
  const position = { x: p.x, z: p.z };
  const current = car.getState();
  const ownDistance = Math.hypot(current.position.x - p.x, current.position.z - p.z);
  const nearby = traffic.nearestVehicle(position, 8);
  if (ownDistance <= 5.8 && (!nearby || ownDistance <= nearby.distance)) {
    stopWalking();
    toast('Back in your vehicle.');
    return;
  }
  if (!nearby) {
    toast('Move closer to a parked or traffic vehicle.');
    return;
  }

  const oldForward = new THREE.Vector3(1, 0, 0).applyQuaternion(current.rotation);
  const oldYaw = Math.atan2(-oldForward.z, oldForward.x);
  traffic.addParkedVehicle({
    x: current.position.x, z: current.position.z, yaw: oldYaw
  }, 0x267eb7);

  const target = nearby.entity;
  const destination = { ...target.spawn };
  const speed = target.moving ? target.speed : 0;
  traffic.removeVehicle(target);
  stopWalking();
  car.reset(destination);
  if (speed > 0) {
    car.chassis.setLinvel({
      x: Math.cos(destination.yaw) * speed,
      y: 0,
      z: -Math.sin(destination.yaw) * speed
    }, true);
  }
  car.root.visible = true;
  toast('Vehicle taken. You are now driving it.');
}

function updatePedestrian(dt) {
  if (!pedestrianBody) return;
  const forward = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
  const side = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
  const speed = keys.ShiftLeft || keys.ShiftRight ? 6.0 : 3.4;
  const scale = Math.hypot(forward, side) > 1 ? Math.SQRT1_2 : 1;
  const velocity = pedestrianBody.linvel();
  const vx = (-Math.sin(pedestrianYaw) * forward + Math.cos(pedestrianYaw) * side) * speed * scale;
  const vz = (-Math.cos(pedestrianYaw) * forward - Math.sin(pedestrianYaw) * side) * speed * scale;
  pedestrianBody.setLinvel({ x: vx, y: velocity.y, z: vz }, true);

  footAccumulator += Math.min(dt, 0.05);
  const fixed = 1 / 60;
  while (footAccumulator >= fixed) {
    physics.step();
    footAccumulator -= fixed;
  }
  const p = pedestrianBody.translation();
  if (car) car.syncVisuals();
  pedestrianVisual.position.set(p.x, p.y - 0.78, p.z);
  pedestrianVisual.rotation.y = pedestrianYaw;
}

function updateInteractionPrompt() {
  const prompt = $('interaction-prompt');
  if (!worldReady || !prompt) return;
  if (!onFoot) {
    prompt.textContent = car && car.getState().speedMph > 4 ? 'SLOW DOWN TO EXIT · E' : 'EXIT VEHICLE · E';
    prompt.classList.remove('hidden');
    return;
  }
  if (!pedestrianBody) { prompt.classList.add('hidden'); return; }
  const p = pedestrianBody.translation();
  const own = car.getState();
  const ownDistance = Math.hypot(own.position.x - p.x, own.position.z - p.z);
  const nearby = traffic ? traffic.nearestVehicle({ x: p.x, z: p.z }, 8) : null;
  if (ownDistance <= 5.8 && (!nearby || ownDistance <= nearby.distance)) {
    prompt.textContent = 'ENTER YOUR VEHICLE · E';
  } else if (nearby) {
    prompt.textContent = (nearby.entity.moving ? 'TAKE TRAFFIC VEHICLE' : 'TAKE PARKED VEHICLE') + ' · E';
  } else {
    prompt.textContent = 'FIND A VEHICLE · E TO ENTER';
  }
  prompt.classList.remove('hidden');
}

function loadCity(query) {
  if (loading) return;
  if (onFoot) stopWalking();
  if (traffic) traffic.clear();
  $('interaction-prompt')?.classList.add('hidden');
  const name = typeof query === 'string' ? query : ((query && query.display_name) || 'selected map location');
  loading = true;
  showLoading('Finding ' + name, 'Loading nearby roads first, then adding the surrounding world…');
  setWorldStatus('Loading real city data', 'Connecting to OpenStreetMap…');
  city.onStreamingStatus = status => {
    if (worldReady) setWorldStatus('WORLD READY · STREAMING', status);
  };
  city.load(query, (title, detail) => {
    $('loading-title').textContent = title;
    $('loading-message').textContent = detail;
  }).then(result => {
    lastSpawn = result.spawn;
    car.root.visible = true;
    car.reset(lastSpawn);
    if (traffic) traffic.syncWorld(city);
    $('place-name').textContent = result.name.split(',').slice(0, 3).join(',');
    $('city-query').value = result.name.split(',').slice(0, 3).join(',');
    const cityCenter = getCityCenter();
    if (locationMap && cityCenter) {
      locationMap.setView(cityCenter, 15);
      if (mapMarker) mapMarker.setLatLng(cityCenter);
    }
    selectedMapPoint = null;
    $('teleport-map').disabled = true;
    $('map-selection').textContent = 'Select a destination on the map';
    worldReady = true;
    setWorldStatus('WORLD READY',
      result.roads.toLocaleString() + ' roads · ' +
      result.buildings.toLocaleString() + ' buildings · ' +
      result.trees.toLocaleString() + ' trees · ' +
      result.parkingLots.toLocaleString() + ' parking lots · ' +
      result.churches.toLocaleString() + ' worship sites · ' +
      result.schools.toLocaleString() + ' school campuses · ' +
      result.water.toLocaleString() + ' water features · ' +
      result.parks.toLocaleString() + ' parks/woodlands · ' +
      (result.terrain ? 'elevation terrain loaded.' : 'flat terrain fallback.') + ' · ' +
      (traffic ? traffic.trafficCount + ' AI vehicles · ' + traffic.parkedCount + ' parked' : '') +
      ' · ' + city.getStreamingStatus());
    hideLoading();
    toast('Welcome to ' + result.name.split(',')[0] + '.');
  }).catch(error => {
    console.error(error);
    setWorldStatus('MAP LOAD FAILED', error.message);
    const report = city && city.lastLoadError ? city.lastLoadError : null;
    const phase = report ? report.phase : (city && city.loadPhase ? city.loadPhase : 'Unknown');
    showError((error && error.message ? error.message : String(error)) +
      ' Load stage: ' + phase + '. Check your connection or try a more specific city search.', error);
  }).finally(() => { loading = false; });
}

function openLocationMap() {
  const L = window.L;
  if (!L || typeof L.map !== 'function') {
    toast('The map library did not load. Check your connection and reload Dylan.Earth.');
    console.error('Leaflet is unavailable; check the Leaflet script request in index.html.');
    return;
  }

  $('map-overlay').classList.remove('hidden');
  try {
    if (!locationMap) {
      locationMap = L.map('location-map', { zoomControl: true, scrollWheelZoom: true, tap: true });
      const center = getCityCenter() || [37.0299, -76.3452];
      locationMap.setView(center, 14);
      const tiles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, attribution: '&copy; OpenStreetMap contributors'
      });
      tiles.on('tileerror', () => {
        if (!locationMap._tileErrorShown) {
          locationMap._tileErrorShown = true;
          toast('Map tiles could not load. Check your connection and try again.');
        }
      });
      tiles.addTo(locationMap);
      locationMap.on('click', event => {
        selectedMapPoint = { lat: event.latlng.lat, lon: event.latlng.lng };
        if (mapMarker) mapMarker.setLatLng(event.latlng);
        else mapMarker = L.marker(event.latlng).addTo(locationMap);
        $('map-selection').textContent = selectedMapPoint.lat.toFixed(5) + ', ' + selectedMapPoint.lon.toFixed(5);
        $('teleport-map').disabled = false;
      });
    } else {
      const center = getCityCenter() || [37.0299, -76.3452];
      locationMap.setView(center, 14);
    }
    setTimeout(() => locationMap.invalidateSize(true), 100);
  } catch (error) {
    console.error('Could not open the world map:', error);
    $('map-overlay').classList.add('hidden');
    toast('Could not open the map: ' + (error.message || String(error)));
  }
}
function animate(time) {
  requestAnimationFrame(animate);
  const dt = Math.min((time - previousTime) / 1000 || 0, 0.05);
  previousTime = time;
  if (car && worldReady) {
    if (traffic && time - lastTrafficSync > 1800) {
      traffic.syncWorld(city);
      lastTrafficSync = time;
    }
    const before = onFoot && pedestrianBody
      ? pedestrianBody.translation()
      : car.getState().position;
    const focusBefore = { x: before.x, z: before.z };
    if (traffic) traffic.update(dt, focusBefore);

    if (onFoot) updatePedestrian(dt);
    else car.update(dt, input);

    const state = onFoot && pedestrianBody
      ? pedestrianBody.translation()
      : car.getState().position;
    city.updateGroundSupport(state.x, state.z);
    city.updateStreamingPosition(state.x, state.z);
    sunlight.target.position.set(state.x, 0, state.z);
    sunlight.position.copy(sunlight.target.position).add(sunOffset);

    if (onFoot && pedestrianBody) {
      const p = pedestrianBody.translation();
      const desired = new THREE.Vector3(
        p.x + Math.sin(pedestrianYaw) * 5.4,
        p.y + 2.65,
        p.z + Math.cos(pedestrianYaw) * 5.4
      );
      camera.position.lerp(desired, 1 - Math.pow(0.001, dt || 0.016));
      camera.lookAt(p.x, p.y + 0.72, p.z);
    } else {
      const vehicle = car.getState();
      const forward = new THREE.Vector3(1, 0, 0).applyQuaternion(vehicle.rotation).normalize();
      let desiredPosition, lookAt;
      if (cameraMode === 1) {
        desiredPosition = vehicle.position.clone().addScaledVector(forward, 0.8).add(new THREE.Vector3(0, 1.65, 0));
        lookAt = desiredPosition.clone().addScaledVector(forward, 26);
      } else if (cameraMode === 2) {
        desiredPosition = vehicle.position.clone().addScaledVector(forward, -13).add(new THREE.Vector3(0, 10, 0));
        lookAt = vehicle.position.clone().add(new THREE.Vector3(0, 0.6, 0));
      } else {
        desiredPosition = vehicle.position.clone().addScaledVector(forward, -9.5).add(new THREE.Vector3(0, 4.1, 0));
        lookAt = vehicle.position.clone().addScaledVector(forward, 3.5).add(new THREE.Vector3(0, 1, 0));
      }
      const blend = 1 - Math.pow(0.001, dt || 0.016);
      camera.position.lerp(desiredPosition, blend);
      camera.lookAt(lookAt);
    }
    updateHUD();
    updateInteractionPrompt();
  }
  renderer.render(scene, camera);
}

async function start() {
  try {
    setWorldStatus('Initializing physics', 'Starting the Rapier 3D vehicle physics engine…');
    await RAPIER.init();
    rapier = RAPIER;
    physics = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    physics.timestep = 1 / 60;
    city = new CityWorld(scene, physics, RAPIER);
    car = new PlayerCar(scene, physics, RAPIER);
    traffic = new TrafficSystem(scene, physics, RAPIER);
    createPedestrianVisual();
    canvas.addEventListener('click', () => {
      if (onFoot && !document.pointerLockElement) canvas.requestPointerLock?.();
    });
    addEventListener('mousemove', event => {
      if (onFoot && document.pointerLockElement === canvas) {
        pedestrianYaw -= event.movementX * 0.0022;
      }
    });
    car.root.traverse(object => {
      if (object.isMesh) { object.castShadow = true; object.receiveShadow = true; }
    });
    $('city-search').addEventListener('submit', event => {
      event.preventDefault();
      const query = $('city-query').value.trim();
      if (query) loadCity(query);
    });
    $('retry-load').addEventListener('click', () => loadCity($('city-query').value.trim() || DEFAULT_LOCATION));
    $('reset-car').addEventListener('click', () => {
      if (lastSpawn && worldReady) car.reset(lastSpawn);
      toast(worldReady ? 'Car reset to the nearest mapped road.' : 'Load a city first.');
    });
    $('open-map').addEventListener('click', openLocationMap);
    $('teleport-map').addEventListener('click', () => {
      if (!selectedMapPoint || loading) return;
      const destination = {
        lat: String(selectedMapPoint.lat),
        lon: String(selectedMapPoint.lon),
        display_name: 'Map location (' + selectedMapPoint.lat.toFixed(4) + ', ' + selectedMapPoint.lon.toFixed(4) + ')'
      };
      $('map-overlay').classList.add('hidden');
      loadCity(destination);
    });
    $('close-map').addEventListener('click', () => $('map-overlay').classList.add('hidden'));
    $('map-overlay').addEventListener('click', event => {
      if (event.target === $('map-overlay')) $('map-overlay').classList.add('hidden');
    });
    $('camera-mode').addEventListener('click', () => {
      cameraMode = (cameraMode + 1) % 3;
      setCameraLabel();
    });
    $('fullscreen').addEventListener('click', () => {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
      else document.exitFullscreen?.();
    });
    addEventListener('keydown', event => {
      if (!$('map-overlay').classList.contains('hidden')) {
        if (event.code === 'Escape') $('map-overlay').classList.add('hidden');
        event.preventDefault();
        return;
      }
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) event.preventDefault();
      keys[event.code] = true;
      updateInput();
      if (event.repeat) return;
      if (event.code === 'KeyE') {
        event.preventDefault();
        if (onFoot) enterNearbyVehicle();
        else leaveVehicle();
        return;
      }
      if (event.code === 'KeyR' && lastSpawn && !onFoot) {
        car.reset(lastSpawn);
        toast('Car reset.');
      }
      if (event.code === 'KeyC' && !onFoot) {
        cameraMode = (cameraMode + 1) % 3;
        setCameraLabel();
      }
    });
    addEventListener('keyup', event => {
      keys[event.code] = false;
      updateInput();
    });
    addEventListener('blur', () => {
      for (const key of Object.keys(keys)) keys[key] = false;
      updateInput();
    });
    addEventListener('resize', () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.1));
      renderer.setSize(window.innerWidth, window.innerHeight);
    });
    setCameraLabel();
    loadCity(DEFAULT_LOCATION);
  } catch (error) {
    console.error(error);
    setWorldStatus('ENGINE FAILED', error.message || 'Could not initialize 3D physics.');
    showError('The 3D or physics library could not start. Reload the page and check that the CDN is reachable.');
  }
}

requestAnimationFrame(animate);
start();
