import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { CityWorld } from './city-world-v070-fix1.js';
import { PlayerCar } from './vehicle.js?v=0.7.0-fix1';

const BUILD_VERSION = '0.7.0-fix1';
const $ = id => document.getElementById(id);
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.shadowMap.enabled = false;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xaac5d8);
scene.fog = new THREE.Fog(0xaac5d8, 520, 2100);
const camera = new THREE.PerspectiveCamera(66, window.innerWidth / window.innerHeight, 0.1, 4200);
camera.position.set(0, 5, 12);
scene.add(new THREE.HemisphereLight(0xe5f3ff, 0x526247, 1.42));
const sunlight = new THREE.DirectionalLight(0xfff0d8, 2.0);
sunlight.position.set(-240, 420, 190);
scene.add(sunlight);

const keys = Object.create(null);
const input = { forward: false, reverse: false, left: false, right: false, brake: false };
let rapier, physics, city, car, loading = false, worldReady = false, lastSpawn = null;
let cameraMode = 0;
let locationMap = null;
let mapMarker = null;
let selectedMapPoint = null;
let toastTimer = null;
let previousTime = 0;
let lastStreamingCheck = 0;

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
  if (!car) return;
  const state = car.getState();
  $('speed').textContent = state.speedMph;
  const reverse = input.reverse && !input.forward;
  $('gear').textContent = reverse ? 'R' : (state.speedMph < 1 && !input.forward ? 'P' : 'D');
  $('drive-mode').textContent = reverse ? 'REVERSE' : (state.speedMph < 1 && !input.forward ? 'IDLE' : 'DRIVE');
}
function loadCity(query) {
  if (loading) return;
  const name = typeof query === 'string' ? query : ((query && query.display_name) || 'selected map location');
  loading = true;
  showLoading('Finding ' + name, 'Searching place names and loading real OpenStreetMap roads and building footprints…');
  setWorldStatus('Loading real city data', 'Connecting to OpenStreetMap…');
  city.load(query, (title, detail) => {
    $('loading-title').textContent = title;
    $('loading-message').textContent = detail;
  }).then(result => {
    lastSpawn = result.spawn;
    car.reset(lastSpawn);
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
      result.water.toLocaleString() + ' water features · ' +
      result.parks.toLocaleString() + ' parks/woodlands · ' +
      (result.terrain ? 'elevation terrain loaded.' : 'flat terrain fallback.') + ' · ' + city.getStreamingStatus());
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
    car.update(dt, input);
    const state = car.getState();
    if (time - lastStreamingCheck > 850) {
      city.updateStreamingPosition(state.position.x, state.position.z);
      city.updateGroundSupport(state.position.x, state.position.z);
      lastStreamingCheck = time;
    }
    const forward = new THREE.Vector3(1, 0, 0).applyQuaternion(state.rotation).normalize();
    let desiredPosition, lookAt;
    if (cameraMode === 1) {
      desiredPosition = state.position.clone().addScaledVector(forward, 0.8).add(new THREE.Vector3(0, 1.65, 0));
      lookAt = desiredPosition.clone().addScaledVector(forward, 26);
    } else if (cameraMode === 2) {
      desiredPosition = state.position.clone().addScaledVector(forward, -13).add(new THREE.Vector3(0, 10, 0));
      lookAt = state.position.clone().add(new THREE.Vector3(0, 0.6, 0));
    } else {
      desiredPosition = state.position.clone().addScaledVector(forward, -9.5).add(new THREE.Vector3(0, 4.1, 0));
      lookAt = state.position.clone().addScaledVector(forward, 3.5).add(new THREE.Vector3(0, 1, 0));
    }
    const blend = 1 - Math.pow(0.001, dt || 0.016);
    camera.position.lerp(desiredPosition, blend);
    camera.lookAt(lookAt);
    updateHUD();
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
    city.onStreamingStatus = status => {
      if (!worldReady) return;
      const detail = city.roadCount.toLocaleString() + ' roads · ' +
        city.buildingCount.toLocaleString() + ' buildings · ' +
        city.treeCount.toLocaleString() + ' trees';
      setWorldStatus('WORLD READY', detail + ' · ' + status);
    };
    $('city-search').addEventListener('submit', event => {
      event.preventDefault();
      const query = $('city-query').value.trim();
      if (query) loadCity(query);
    });
    $('retry-load').addEventListener('click', () => loadCity($('city-query').value.trim() || 'Hampton, Virginia'));
    $('reset-car').addEventListener('click', () => {
      if (lastSpawn && worldReady) car.reset(lastSpawn);
      toast(worldReady ? 'Car reset to the nearest mapped road.' : 'Load a city first.');
    });
    $('open-map').addEventListener('click', openLocationMap);
    $('teleport-map').addEventListener('click', () => {
      if (!selectedMapPoint || loading || !worldReady) return;
      const destination = { lat: selectedMapPoint.lat, lon: selectedMapPoint.lon };
      loading = true;
      $('map-overlay').classList.add('hidden');
      showLoading('Preparing nearby streets', 'Loading this area into the existing Hampton world. The rest of the map stays in place…');
      city.prepareLocation(destination.lat, destination.lon).then(spawn => {
        lastSpawn = spawn;
        car.reset(spawn);
        selectedMapPoint = null;
        $('teleport-map').disabled = true;
        $('map-selection').textContent = 'Select a destination on the map';
        hideLoading();
        toast('Moved to the selected area. Nearby streets will keep loading as you drive.');
        if (locationMap) {
          locationMap.setView([destination.lat, destination.lon], 15);
          if (mapMarker) mapMarker.setLatLng([destination.lat, destination.lon]);
        }
        const detail = city.roadCount.toLocaleString() + ' roads · ' +
          city.buildingCount.toLocaleString() + ' buildings · ' + city.getStreamingStatus();
        setWorldStatus('WORLD READY', detail);
      }).catch(error => {
        console.error('Could not prepare the selected area:', error);
        showError(error.message || String(error), error);
      }).finally(() => { loading = false; });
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
      if (event.code === 'KeyR' && lastSpawn) {
        car.reset(lastSpawn);
        toast('Car reset.');
      }
      if (event.code === 'KeyC') {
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
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      renderer.setSize(window.innerWidth, window.innerHeight);
    });
    setCameraLabel();
    loadCity('Hampton, Virginia');
  } catch (error) {
    console.error(error);
    setWorldStatus('ENGINE FAILED', error.message || 'Could not initialize 3D physics.');
    showError('The 3D or physics library could not start. Reload the page and check that the CDN is reachable.');
  }
}

requestAnimationFrame(animate);
start();
