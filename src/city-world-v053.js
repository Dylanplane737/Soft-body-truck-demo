import * as THREE from 'three';

const ROAD_WIDTH = {
  motorway: 15, trunk: 13, primary: 11, secondary: 9,
  tertiary: 8, unclassified: 7, residential: 7,
  living_street: 6, service: 5, road: 6
};
const ROAD_TYPES = Object.keys(ROAD_WIDTH).join('|');
const BUILDING_COLORS = [0xc5c1b7, 0xb7c2c8, 0xc9b79e, 0x969f9c, 0xd0cfc7, 0xaab3bd];

function localPoint(lat, lon, origin) {
  if (!isValidGeoPoint(origin)) {
    throw new Error('Map geometry could not be built because the city origin was missing or invalid.');
  }
  if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon))) {
    throw new Error('Map geometry contained a coordinate that was not a valid number.');
  }
  const radius = 6378137;
  const originLat = Number(origin.lat);
  const originLon = Number(origin.lon);
  return {
    x: (Number(lon) - originLon) * Math.PI / 180 * radius * Math.cos(originLat * Math.PI / 180),
    z: -(Number(lat) - originLat) * Math.PI / 180 * radius
  };
}
function distanceToSegmentOrigin(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, -(a.x * dx + a.z * dz) / (dx * dx + dz * dz || 1)));
  return { x: a.x + dx * t, z: a.z + dz * t, dx, dz, distance: Math.hypot(a.x + dx * t, a.z + dz * t) };
}
function isValidGeoPoint(point) {
  if (!point || typeof point !== 'object') return false;
  const lat = point.lat;
  const lon = point.lon;
  if (lat === null || lat === undefined || lon === null || lon === undefined) return false;
  if ((typeof lat === 'string' && !lat.trim()) || (typeof lon === 'string' && !lon.trim())) return false;
  const numericLat = Number(lat);
  const numericLon = Number(lon);
  return Number.isFinite(numericLat) && Number.isFinite(numericLon) &&
    numericLat >= -90 && numericLat <= 90 &&
    numericLon >= -180 && numericLon <= 180;
}

function cleanGeoPoints(points) {
  return Array.isArray(points) ? points.filter(isValidGeoPoint) : [];
}

function sameGeoPoint(a, b) {
  if (!isValidGeoPoint(a) || !isValidGeoPoint(b)) return false;
  return Math.abs(Number(a.lat) - Number(b.lat)) < 1e-7 &&
    Math.abs(Number(a.lon) - Number(b.lon)) < 1e-7;
}

function stitchOuterRings(relation) {
  const pending = (Array.isArray(relation?.members) ? relation.members : [])
    .filter(member => member && member.type === 'way' && (!member.role || member.role === 'outer') &&
      Array.isArray(member.geometry))
    .map(member => cleanGeoPoints(member.geometry))
    .filter(geometry => geometry.length >= 2)
    .map(geometry => geometry.slice());
  const rings = [];

  while (pending.length) {
    const ring = pending.shift();
    let changed = true;
    let guard = 0;
    while (changed && pending.length && guard++ < 100) {
      changed = false;
      if (sameGeoPoint(ring[0], ring[ring.length - 1])) break;
      for (let i = 0; i < pending.length; i++) {
        const segment = pending[i];
        const first = ring[0], last = ring[ring.length - 1];
        if (sameGeoPoint(last, segment[0])) ring.push(...segment.slice(1));
        else if (sameGeoPoint(last, segment[segment.length - 1])) ring.push(...segment.slice().reverse().slice(1));
        else if (sameGeoPoint(first, segment[segment.length - 1])) ring.unshift(...segment.slice(0, -1));
        else if (sameGeoPoint(first, segment[0])) ring.unshift(...segment.slice(1).reverse());
        else continue;
        pending.splice(i, 1);
        changed = true;
        break;
      }
    }
    if (ring.length >= 4 && sameGeoPoint(ring[0], ring[ring.length - 1])) rings.push(ring);
  }
  return rings;
}

function interpolateTerrain(terrain, x, z) {
  const { gridSize, radius, elevations } = terrain;
  const gx = THREE.MathUtils.clamp((x + radius) / (radius * 2) * (gridSize - 1), 0, gridSize - 1);
  const gz = THREE.MathUtils.clamp((z + radius) / (radius * 2) * (gridSize - 1), 0, gridSize - 1);
  const x0 = Math.floor(gx), z0 = Math.floor(gz);
  const x1 = Math.min(gridSize - 1, x0 + 1), z1 = Math.min(gridSize - 1, z0 + 1);
  const tx = gx - x0, tz = gz - z0;
  const at = (ix, iz) => elevations[iz * gridSize + ix] - terrain.baseElevation;
  const a = THREE.MathUtils.lerp(at(x0, z0), at(x1, z0), tx);
  const b = THREE.MathUtils.lerp(at(x0, z1), at(x1, z1), tx);
  return THREE.MathUtils.lerp(a, b, tz);
}

function distanceToRoads(x, z, segments) {
  let best = Infinity;
  for (const segment of segments) {
    const dx = segment.b.x - segment.a.x;
    const dz = segment.b.z - segment.a.z;
    const lengthSquared = dx * dx + dz * dz || 1;
    const t = THREE.MathUtils.clamp(((x - segment.a.x) * dx + (z - segment.a.z) * dz) / lengthSquared, 0, 1);
    const px = segment.a.x + dx * t;
    const pz = segment.a.z + dz * t;
    const distance = Math.hypot(x - px, z - pz);
    if (distance < best) best = distance;
  }
  return best;
}

function buildingHeight(tags, featureId = 0) {
  const heightText = String(tags.height || '').trim();
  const rawHeight = parseFloat(heightText.replace(/[^0-9.]/g, ''));
  const heightMeters = /(?:ft|feet|')/i.test(heightText) ? rawHeight * 0.3048 : rawHeight;
  if (Number.isFinite(heightMeters) && heightMeters >= 3 && heightMeters <= 180) return heightMeters;

  const levels = parseFloat(tags['building:levels'] || '');
  if (Number.isFinite(levels) && levels > 0 && levels <= 45) return levels * 3.1;

  // Use mapped building type first, then a stable ID-based variation rather than
  // giving every untagged building the same six-metre height.
  const kind = String(tags.building || '').toLowerCase();
  const seed = Math.abs(Number.parseInt(String(featureId), 10) || 0);
  const variation = (seed % 7) * 0.55;
  if (kind === 'industrial' || kind === 'warehouse') return 8.5 + variation;
  if (['apartments', 'commercial', 'office', 'hotel', 'hospital'].includes(kind)) return 12 + variation * 1.5;
  if (['school', 'university', 'civic', 'public', 'government'].includes(kind)) return 9 + variation;
  if (['house', 'detached', 'residential', 'semidetached_house', 'terrace'].includes(kind)) return 5.5 + variation * 0.7;
  if (kind === 'retail') return 6.5 + variation;
  return 6 + variation;
}

export class CityWorld {
  constructor(scene, physics, rapier) {
    this.scene = scene;
    this.physics = physics;
    this.RAPIER = rapier;
    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.staticBodies = [];
    this.roadSegments = [];
    this.origin = null;
    this.label = '';
    this.roadCount = 0;
    this.buildingCount = 0;
    this.placeCache = new Map();
    this.terrainCache = new Map();
    this.lastTerrainRequestAt = 0;
    this.loadPhase = 'Not started';
  }

  async load(query, onStatus = () => {}) {
    this.lastLoadError = null;
    try {
      return await this.loadInternal(query, onStatus);
    } catch (error) {
      this.lastLoadError = {
        phase: this.loadPhase || 'Unknown',
        name: error && error.name ? error.name : 'Error',
        message: error && error.message ? error.message : String(error),
        stack: error && error.stack ? String(error.stack) : ''
      };
      throw error;
    }
  }

  async loadInternal(query, onStatus = () => {}) {
    this.loadPhase = 'Finding place';
    const place = query && typeof query === 'object' ? query : await this.findPlace(query);
    this.loadPhase = 'Checking place coordinates';
    if (!isValidGeoPoint(place)) {
      throw new Error('The place search returned an incomplete or invalid location. Try a nearby street address or a more specific city name.');
    }
    const lat = Number(place.lat);
    const lon = Number(place.lon);
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      throw new Error('The place search returned coordinates outside the valid latitude/longitude range.');
    }
    const displayName = (place.display_name || 'selected location').split(',').slice(0, 3).join(',');

    this.loadPhase = 'Downloading roads';
    onStatus('Downloading real streets', 'Loading the road network around ' + displayName + '…');
    const roads = await this.fetchWays(
      '[out:json][timeout:25];way(around:720,' + lat + ',' + lon + ')["highway"~"^(' + ROAD_TYPES + ')$"];out geom 2200;',
      lat, lon, onStatus, 'roads', 4, true
    );
    if (!roads.length) throw new Error('The map service returned no roads for this area. Try searching for a nearby city centre.');

    let buildings = [];
    try {
      this.loadPhase = 'Downloading buildings and school footprints';
      onStatus('Loading building footprints', 'Searching a wider area for buildings, schools, and multipolygon footprints…');
      const radius = 1100;
      const latDelta = radius / 111320;
      const lonDelta = radius / (111320 * Math.max(0.2, Math.cos(lat * Math.PI / 180)));
      const south = lat - latDelta, north = lat + latDelta;
      const west = lon - lonDelta, east = lon + lonDelta;
      const bbox = [south, west, north, east].map(value => value.toFixed(6)).join(',');
      const buildingQuery = '[out:json][timeout:25];(' +
        'way(around:' + radius + ',' + lat + ',' + lon + ')["building"];' +
        'relation(around:' + radius + ',' + lat + ',' + lon + ')["building"];' +
        'way(around:' + radius + ',' + lat + ',' + lon + ')["amenity"~"^(school|college|university)$"];' +
        'relation(around:' + radius + ',' + lat + ',' + lon + ')["amenity"~"^(school|college|university)$"];' +
        'way(around:' + radius + ',' + lat + ',' + lon + ')["landuse"="education"];' +
        'relation(around:' + radius + ',' + lat + ',' + lon + ')["landuse"="education"];' +
        'node(around:' + radius + ',' + lat + ',' + lon + ')["amenity"~"^(school|college|university)$"];' +
        ');out geom(' + bbox + ') 1500;';
      buildings = await this.fetchWays(buildingQuery, lat, lon, onStatus, 'buildings', 3, true);
    } catch (error) {
      console.warn('Building footprints unavailable; continuing with roads:', error);
      onStatus('Finishing the city', 'Roads are ready. Building data was unavailable from the map servers.');
    }

    let terrain = null;
    try {
      this.loadPhase = 'Downloading elevation samples';
      onStatus('Sampling real terrain', 'Downloading elevation samples for the surrounding landscape…');
      terrain = await this.fetchTerrain(lat, lon);
    } catch (error) {
      console.warn('Terrain elevation unavailable; using a flat fallback:', error);
      onStatus('Finishing the landscape', 'Elevation data was unavailable, so this area will use level ground.');
    }

    this.loadPhase = 'Building road geometry';
    this.clear();
    this.origin = { lat, lon };
    this.label = place.display_name || displayName;
    this.roadSegments = [];
    this.roadCount = roads.length;
    this.buildingCount = 0;

    this.addRoads(roads);
    if (buildings.length) {
      this.loadPhase = 'Building building geometry';
      this.addBuildings(buildings);
    }
    this.loadPhase = 'Building terrain collider';
    this.addGround(terrain);
    this.loadPhase = 'Finding a safe spawn point';
    const spawn = this.findSpawn();
    this.loadPhase = 'Ready';

    return {
      name: this.label,
      roads: this.roadCount,
      buildings: this.buildingCount,
      terrain: Boolean(terrain),
      spawn
    };
  }

  async fetchTerrain(lat, lon) {
    const cacheKey = lat.toFixed(3) + ',' + lon.toFixed(3);
    if (this.terrainCache.has(cacheKey)) return this.terrainCache.get(cacheKey);

    // Open Topo Data's public endpoint accepts up to 100 locations per request.
    // A 9x9 SRTM sample grid keeps this to one request per world load.
    const gridSize = 9;
    const radius = 1100;
    const locations = [];
    for (let row = 0; row < gridSize; row++) {
      for (let column = 0; column < gridSize; column++) {
        const x = -radius + (column / (gridSize - 1)) * radius * 2;
        const z = -radius + (row / (gridSize - 1)) * radius * 2;
        const sampleLat = lat - z / 111320;
        const sampleLon = lon + x / (111320 * Math.max(0.2, Math.cos(lat * Math.PI / 180)));
        locations.push(sampleLat.toFixed(6) + ',' + sampleLon.toFixed(6));
      }
    }

    const waitMs = Math.max(0, 1100 - (Date.now() - this.lastTerrainRequestAt));
    if (waitMs) await new Promise(resolve => setTimeout(resolve, waitMs));
    this.lastTerrainRequestAt = Date.now();

    const response = await fetch('https://api.opentopodata.org/v1/srtm90m', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', 'Accept': 'application/json' },
      body: 'locations=' + encodeURIComponent(locations.join('|')) + '&interpolation=cubic',
      credentials: 'omit',
      signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) throw new Error('Elevation service returned HTTP ' + response.status);
    const json = await response.json();
    if (json.status !== 'OK' || !Array.isArray(json.results) || json.results.length !== gridSize * gridSize) {
      throw new Error('Elevation service returned incomplete terrain samples');
    }
    const elevations = json.results.map(result => result.elevation === null || result.elevation === undefined ? NaN : Number(result.elevation));
    if (elevations.some(value => !Number.isFinite(value))) throw new Error('Terrain data contains missing elevation samples');

    const terrain = {
      gridSize,
      radius,
      elevations,
      baseElevation: elevations[Math.floor(gridSize / 2) * gridSize + Math.floor(gridSize / 2)]
    };
    this.terrainCache.set(cacheKey, terrain);
    return terrain;
  }

  async findPlace(query) {
    const key = String(query || '').trim().toLowerCase();
    if (!key) throw new Error('Enter a city, school, or street address to load.');
    if (this.placeCache.has(key)) {
      const cached = this.placeCache.get(key);
      if (isValidGeoPoint(cached)) return cached;
      this.placeCache.delete(key);
    }

    // Photon is a browser-friendly OSM geocoder. Keep Nominatim as a fallback.
    try {
      const url = 'https://photon.komoot.io/api/?limit=1&q=' + encodeURIComponent(query);
      const response = await fetch(url, { headers: { 'Accept': 'application/json' }, signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw new Error('Photon returned HTTP ' + response.status);
      const json = await response.json();
      const feature = Array.isArray(json?.features)
        ? json.features.find(item => item && item.geometry && Array.isArray(item.geometry.coordinates))
        : null;
      const coordinates = feature?.geometry?.coordinates;
      if (Array.isArray(coordinates) && coordinates.length >= 2 &&
        coordinates[0] !== null && coordinates[0] !== undefined &&
        coordinates[1] !== null && coordinates[1] !== undefined &&
        Number.isFinite(Number(coordinates[0])) && Number.isFinite(Number(coordinates[1])) &&
        Number(coordinates[1]) >= -90 && Number(coordinates[1]) <= 90 &&
        Number(coordinates[0]) >= -180 && Number(coordinates[0]) <= 180) {
        const p = feature.properties && typeof feature.properties === 'object' ? feature.properties : {};
        const display = [p.name, p.city || p.locality || p.county, p.state, p.country]
          .filter((value, index, values) => value && values.indexOf(value) === index).join(', ');
        const place = { lon: String(coordinates[0]), lat: String(coordinates[1]), display_name: display || query };
        this.placeCache.set(key, place);
        return place;
      }
    } catch (error) {
      console.warn('Photon lookup failed; trying Nominatim:', error);
    }

    // Nominatim is only queried after an explicit form submission, never as autocomplete.
    const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=' + encodeURIComponent(query);
    const response = await fetch(url, { headers: { 'Accept': 'application/json', 'Accept-Language': 'en' }, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('Place search services failed (HTTP ' + response.status + ').');
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error('The place search returned an unexpected response.');
    const place = data.find(entry => isValidGeoPoint(entry));
    if (!place) throw new Error('No matching place with valid coordinates was found. Try adding a state or country.');
    this.placeCache.set(key, place);
    return place;
  }

  getOverpassEndpoints(lat, lon) {
    const endpoints = [];
    const inVirginia = lat >= 36.4 && lat <= 39.5 && lon >= -83.8 && lon <= -75.0;

    // Prefer a regional database. The North American service explicitly supports browser CORS.
    if (lon >= 110 && lat < -10) endpoints.push('https://ovp.dresel.systems/api-oc/interpreter');
    else if (lon < -30 && lat >= 15) endpoints.push('https://ovp.dresel.systems/api-na/interpreter');
    else if (lon < -30 && lat < 15 && lat >= -5) endpoints.push('https://ovp.dresel.systems/api-ca/interpreter');
    else if (lon < -30 && lat < -5) endpoints.push('https://ovp.dresel.systems/api-sa/interpreter');
    else if (lon >= -30 && lon <= 60 && lat >= 34) endpoints.push('https://ovp.dresel.systems/api/interpreter');
    else if (lon >= -25 && lon <= 60 && lat < 34 && lat > -40) endpoints.push('https://ovp.dresel.systems/api-af/interpreter');
    else if (lon > 60 && lon < 180) endpoints.push('https://ovp.dresel.systems/api-as/interpreter');

    // Prefer global public services with published support for application use.
    // Private.coffee is a high-capacity global instance; VK Maps is another public fallback.
    endpoints.push(
      'https://overpass.private.coffee/api/interpreter',
      'https://maps.vk.com/osm/tools/overpass/api/'
    );

    // MapRVA is a final, Virginia-only fallback rather than an early dependency.
    if (inVirginia) endpoints.push('https://overpass.maprva.org/api/interpreter');
    return [...new Set(endpoints)];
  }

  async fetchWays(query, lat, lon, onStatus = () => {}, dataKind = 'map data', maxAttempts = 4, requireResults = false) {
    let endpoints = this.getOverpassEndpoints(lat, lon);
    // Reuse a responsive provider for the optional buildings request.
    if (this.lastWorkingEndpoint) {
      endpoints = [this.lastWorkingEndpoint, ...endpoints.filter(endpoint => endpoint !== this.lastWorkingEndpoint)];
    }
    endpoints = endpoints.slice(0, maxAttempts);
    const failures = [];

    for (let index = 0; index < endpoints.length; index++) {
      const endpoint = endpoints[index];
      const host = new URL(endpoint).host;
      onStatus('Loading ' + dataKind + ' (' + (index + 1) + '/' + endpoints.length + ')',
        'Connecting to ' + host + '…');

      try {
        // Keep the client timeout longer than the Overpass QL timeout above.
        // The previous 12-second browser abort could cancel a valid query before
        // the server's own 18-second limit was reached.
        const requestTimeout = dataKind === 'roads' ? 30000 : 22000;
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            'Accept': 'application/json'
          },
          body: 'data=' + encodeURIComponent(query),
          credentials: 'omit',
          signal: AbortSignal.timeout(requestTimeout)
        });

        const body = await response.text();
        if (!response.ok) {
          throw new Error('HTTP ' + response.status + (response.status === 429 ? ' (rate limited)' : ''));
        }

        // Some overloaded Overpass hosts return an HTML/XML error document with HTTP 200.
        // Detect it explicitly instead of exposing a confusing JSON parser error.
        const trimmed = body.trim();
        if (!trimmed || trimmed[0] === '<' || trimmed[0] !== '{') {
          throw new Error('server returned HTML/XML instead of JSON');
        }

        let json;
        try {
          json = JSON.parse(trimmed);
        } catch (error) {
          throw new Error('server returned malformed JSON');
        }
        if (!Array.isArray(json.elements)) throw new Error('server response had no map elements array');
        const ways = json.elements.filter(element =>
          element && element.type === 'way' && element.tags && Array.isArray(element.geometry)
        ).map(element => ({
          ...element,
          geometry: cleanGeoPoints(element.geometry)
        })).filter(element => element.geometry.length >= 2);
        const relations = dataKind === 'buildings' ? json.elements.filter(element =>
          element && element.type === 'relation' && element.tags && Array.isArray(element.members) &&
          (element.tags.building || /^(school|college|university)$/.test(element.tags.amenity || '') || element.tags.landuse === 'education')
        ) : [];
        const schoolNodes = dataKind === 'buildings' ? json.elements.filter(element =>
          element && element.type === 'node' && element.tags &&
          /^(school|college|university)$/.test(element.tags.amenity || '') &&
          isValidGeoPoint(element)
        ) : [];
        const features = ways.slice();
        for (const node of schoolNodes) {
          // Some schools are mapped only as a named point rather than a building outline.
          // Give the point a small ground marker so it is still represented in the world.
          const halfLat = 13 / 111320;
          const halfLon = 13 / (111320 * Math.max(0.2, Math.cos(node.lat * Math.PI / 180)));
          features.push({
            type: 'way', id: String(node.id) + '-school-point', tags: node.tags, sourceNode: node.id,
            geometry: [
              { lat: node.lat - halfLat, lon: node.lon - halfLon },
              { lat: node.lat - halfLat, lon: node.lon + halfLon },
              { lat: node.lat + halfLat, lon: node.lon + halfLon },
              { lat: node.lat + halfLat, lon: node.lon - halfLon },
              { lat: node.lat - halfLat, lon: node.lon - halfLon }
            ]
          });
        }
        for (const relation of relations) {
          const rings = stitchOuterRings(relation);
          rings.forEach((geometry, ringIndex) => {
            features.push({
              type: 'way',
              id: String(relation.id) + '-outer-' + ringIndex,
              tags: relation.tags,
              geometry,
              sourceRelation: relation.id
            });
          });
        }
        if (requireResults && features.length === 0) {
          throw new Error('server returned no map features for this region; trying another provider');
        }
        this.lastWorkingEndpoint = endpoint;
        return features;
      } catch (error) {
        const reason = error && error.message ? error.message : String(error);
        failures.push(host + ': ' + reason);
        console.warn('OpenStreetMap data endpoint failed:', endpoint, error);
        // Do not retry a server after a rate-limit response; move to a different provider.
      }
    }

    throw new Error('Could not download ' + dataKind + '. Tried ' + endpoints.length +
      ' OpenStreetMap data servers: ' + failures.join(' · '));
  }

  clear() {
    for (const body of this.staticBodies) this.physics.removeRigidBody(body);
    this.staticBodies = [];
    this.group.traverse(object => {
      if (object.geometry) object.geometry.dispose();
      if (object.material) {
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach(material => {
          if (material.map) material.map.dispose();
          material.dispose();
        });
      }
    });
    this.scene.remove(this.group);
    this.group = new THREE.Group();
    this.scene.add(this.group);
  }

  addFixedBody() {
    const body = this.physics.createRigidBody(this.RAPIER.RigidBodyDesc.fixed());
    this.staticBodies.push(body);
    return body;
  }

  addGround(terrain = null) {
    if (!terrain) {
      const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(3200, 3200),
        new THREE.MeshStandardMaterial({ color: 0x698568, roughness: 1 })
      );
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -0.22;
      this.group.add(ground);

      const body = this.addFixedBody();
      this.physics.createCollider(
        this.RAPIER.ColliderDesc.cuboid(1600, 0.22, 1600).setTranslation(0, -0.25, 0).setFriction(1),
        body
      );
      return;
    }

    const divisions = 32;
    const size = terrain.radius * 2;
    const positions = [];
    const colors = [];
    const indices = [];
    for (let row = 0; row <= divisions; row++) {
      const z = -terrain.radius + (row / divisions) * size;
      for (let column = 0; column <= divisions; column++) {
        const x = -terrain.radius + (column / divisions) * size;
        const nearestRoad = distanceToRoads(x, z, this.roadSegments);
        const t = THREE.MathUtils.clamp((nearestRoad - 9) / 34, 0, 1);
        const blend = t * t * (3 - 2 * t);
        const elevation = THREE.MathUtils.clamp(interpolateTerrain(terrain, x, z), -75, 75);
        const y = -0.045 + elevation * blend;
        positions.push(x, y, z);

        const slopeTint = THREE.MathUtils.clamp(Math.abs(elevation) / 75, 0, 1);
        colors.push(0.30 - slopeTint * 0.035, 0.43 - slopeTint * 0.055, 0.25 - slopeTint * 0.045);
      }
    }
    for (let row = 0; row < divisions; row++) {
      for (let column = 0; column < divisions; column++) {
        const a = row * (divisions + 1) + column;
        const b = a + 1;
        const c = a + divisions + 1;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const ground = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 1, side: THREE.DoubleSide
    }));
    this.group.add(ground);

    // A matching trimesh collider lets the car drive over the sampled terrain.
    const body = this.addFixedBody();
    this.physics.createCollider(
      this.RAPIER.ColliderDesc.trimesh(new Float32Array(positions), new Uint32Array(indices)).setFriction(1),
      body
    );
  }

  addRoads(ways) {
    if (!isValidGeoPoint(this.origin)) {
      throw new Error('Road construction stopped because the city origin was missing or invalid.');
    }
    const positions = [];
    const colors = [];
    const indices = [];
    const markingPositions = [];
    const colliderBody = this.addFixedBody();
    let vertex = 0;
    let segmentTotal = 0;

    for (const way of ways) {
      if (segmentTotal >= 3200) break;
      const validGeometry = cleanGeoPoints(way?.geometry);
      if (validGeometry.length < 2) continue;
      const points = validGeometry.map(point => localPoint(Number(point.lat), Number(point.lon), this.origin));
      const width = ROAD_WIDTH[way.tags.highway] || 6;
      for (let i = 0; i < points.length - 1; i++) {
        const a = points[i], b = points[i + 1];
        const dx = b.x - a.x, dz = b.z - a.z;
        const length = Math.hypot(dx, dz);
        if (length < 1.2 || length > 350) continue;
        const nx = -dz / length * width / 2;
        const nz = dx / length * width / 2;
        positions.push(
          a.x + nx, 0.018, a.z + nz,
          a.x - nx, 0.018, a.z - nz,
          b.x - nx, 0.018, b.z - nz,
          b.x + nx, 0.018, b.z + nz
        );
        const color = ['motorway', 'trunk'].includes(way.tags.highway) ? [0.25, 0.28, 0.31]
          : ['primary', 'secondary'].includes(way.tags.highway) ? [0.23, 0.25, 0.27]
          : [0.20, 0.22, 0.24];
        for (let k = 0; k < 4; k++) colors.push(...color);
        indices.push(vertex, vertex + 2, vertex + 1, vertex, vertex + 3, vertex + 2);
        vertex += 4;

        const yaw = Math.atan2(dx, dz);
        const rotation = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
        const collider = this.RAPIER.ColliderDesc.cuboid(width / 2, 0.025, length / 2 + 0.18)
          .setTranslation((a.x + b.x) / 2, -0.007, (a.z + b.z) / 2)
          .setRotation(rotation)
          .setFriction(1.15)
          .setRestitution(0.02);
        this.physics.createCollider(collider, colliderBody);

        this.roadSegments.push({ a, b, width });
        segmentTotal++;
        if (['motorway', 'trunk', 'primary', 'secondary'].includes(way.tags.highway)) {
          const dashLength = 5.5, gap = 7;
          for (let d = 3; d < length - 2; d += dashLength + gap) {
            const end = Math.min(length - 1, d + dashLength);
            const ux = dx / length, uz = dz / length;
            const px = -uz * 0.055, pz = ux * 0.055;
            const sx = a.x + ux * d, sz = a.z + uz * d;
            const ex = a.x + ux * end, ez = a.z + uz * end;
            markingPositions.push(sx, 0.04, sz, ex, 0.04, ez);
          }
        }
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const roadMesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.95, side: THREE.DoubleSide
    }));
    this.group.add(roadMesh);

    const markingGeometry = new THREE.BufferGeometry();
    markingGeometry.setAttribute('position', new THREE.Float32BufferAttribute(markingPositions, 3));
    this.group.add(new THREE.LineSegments(markingGeometry, new THREE.LineBasicMaterial({ color: 0xd2cdb0 })));
  }

  addBuildings(ways) {
    if (!isValidGeoPoint(this.origin)) {
      throw new Error('Building construction stopped because the city origin was missing or invalid.');
    }
    const colliderBody = this.addFixedBody();
    const materials = BUILDING_COLORS.map(color => new THREE.MeshStandardMaterial({ color, roughness: 0.88 }));
    const windowPositions = [];
    const windowIndices = [];
    const windowMaterial = new THREE.MeshStandardMaterial({
      color: 0x263d50, metalness: 0.34, roughness: 0.22,
      emissive: 0x152635, emissiveIntensity: 0.22, side: THREE.DoubleSide
    });
    let built = 0;

    for (const way of ways) {
      if (built >= 850 || !Array.isArray(way.geometry) || way.geometry.length < 4) continue;
      const validGeometry = cleanGeoPoints(way?.geometry);
      if (validGeometry.length < 4) continue;
      let points = validGeometry.map(point => localPoint(Number(point.lat), Number(point.lon), this.origin));
      // Keep detailed school and campus outlines, but remove near-duplicate vertices.
      const simplified = [];
      for (const point of points) {
        const previous = simplified[simplified.length - 1];
        if (!previous || Math.hypot(point.x - previous.x, point.z - previous.z) > 0.65) simplified.push(point);
      }
      points = simplified;
      if (points.length < 4 || Math.hypot(points[0].x - points[points.length - 1].x,
        points[0].z - points[points.length - 1].z) > 1.5) continue;

      const xs = points.map(point => point.x), zs = points.map(point => point.z);
      const minX = Math.min(...xs), maxX = Math.max(...xs);
      const minZ = Math.min(...zs), maxZ = Math.max(...zs);
      const width = maxX - minX, depth = maxZ - minZ;
      const tags = way.tags || {};
      const isCampus = /^(school|college|university)$/.test(tags.amenity || '') || tags.landuse === 'education';
      const maxDimension = isCampus ? 650 : 240;
      if (width < 2 || depth < 2 || width > maxDimension || depth > maxDimension) continue;

      const shape = new THREE.Shape();
      shape.moveTo(points[0].x, -points[0].z);
      for (let i = 1; i < points.length; i++) shape.lineTo(points[i].x, -points[i].z);
      shape.closePath();

      // School and university areas are campus grounds, not giant solid buildings.
      // Show the mapped grounds and name, then let individual building footprints render separately.
      if (isCampus && !tags.building) {
        const campusGeometry = new THREE.ShapeGeometry(shape);
        campusGeometry.rotateX(-Math.PI / 2);
        this.group.add(new THREE.Mesh(campusGeometry,
          new THREE.MeshStandardMaterial({ color: 0x587b4c, roughness: 1, side: THREE.DoubleSide })));

        if (tags.name && typeof document !== 'undefined') {
          const canvas = document.createElement('canvas');
          canvas.width = 512;
          canvas.height = 128;
          const context = canvas.getContext('2d');
          if (context) {
            context.fillStyle = 'rgba(15, 28, 20, 0.82)';
            context.beginPath();
            context.roundRect(8, 8, 496, 112, 18);
            context.fill();
            context.font = 'bold 42px system-ui, sans-serif';
            context.textAlign = 'center';
            context.textBaseline = 'middle';
            context.fillStyle = '#f3f8ee';
            const label = String(tags.name).slice(0, 28);
            context.fillText(label, 256, 64, 460);
            const texture = new THREE.CanvasTexture(canvas);
            const labelSprite = new THREE.Sprite(new THREE.SpriteMaterial({
              map: texture, transparent: true, depthWrite: false
            }));
            labelSprite.position.set((minX + maxX) / 2, 0.35, (minZ + maxZ) / 2);
            labelSprite.scale.set(Math.min(44, Math.max(18, width * 0.55)), Math.min(11, Math.max(4, depth * 0.14)), 1);
            this.group.add(labelSprite);
          }
        }
        built++;
        continue;
      }

      const height = buildingHeight(tags, way.id);
      let geometry;
      try {
        geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: 1 });
        geometry.rotateX(-Math.PI / 2);
      } catch (error) {
        console.warn('Skipping malformed building footprint:', error);
        continue;
      }
      const paletteIndex = Math.abs(Number(way.id) || built) % materials.length;
      const rawWallColor = tags['building:colour'] || tags['building:color'] || tags.colour;
      const rawRoofColor = tags['roof:colour'] || tags['roof:color'];
      let wallMaterial = materials[paletteIndex];
      let roofMaterial = null;
      if (rawWallColor) {
        try { wallMaterial = new THREE.MeshStandardMaterial({ color: rawWallColor, roughness: 0.88 }); }
        catch (error) { console.warn('Ignoring unsupported building colour:', rawWallColor); }
      }
      if (rawRoofColor) {
        try { roofMaterial = new THREE.MeshStandardMaterial({ color: rawRoofColor, roughness: 0.92, side: THREE.DoubleSide }); }
        catch (error) { console.warn('Ignoring unsupported roof colour:', rawRoofColor); }
      }
      const mesh = new THREE.Mesh(geometry, wallMaterial);
      mesh.position.y = 0;
      this.group.add(mesh);

      // Only add an extra roof surface when OpenStreetMap provides a distinct roof colour.
      if (roofMaterial) {
        const roofGeometry = new THREE.ShapeGeometry(shape);
        roofGeometry.rotateX(-Math.PI / 2);
        const roofMesh = new THREE.Mesh(roofGeometry, roofMaterial);
        roofMesh.position.y = height + 0.025;
        this.group.add(roofMesh);
      }

      // Generate a restrained window pattern on each exterior wall.
      let area = 0;
      for (let i = 0; i < points.length - 1; i++) {
        area += points[i].x * points[i + 1].z - points[i + 1].x * points[i].z;
      }
      const outwardSign = area >= 0 ? 1 : -1;
      const floorsFromTags = parseFloat(way.tags?.['building:levels'] || '');
      const floors = Math.max(1, Math.min(24,
        Number.isFinite(floorsFromTags) && floorsFromTags > 0 ? Math.round(floorsFromTags) : Math.floor(height / 3.2)));
      for (let i = 0; i < points.length - 1; i++) {
        const a = points[i], b = points[i + 1];
        const dx = b.x - a.x, dz = b.z - a.z;
        const length = Math.hypot(dx, dz);
        if (length < 5) continue;
        const ux = dx / length, uz = dz / length;
        const nx = dz / length * outwardSign, nz = -dx / length * outwardSign;
        const columns = Math.min(24, Math.max(1, Math.floor(length / 2.65)));
        const windowWidth = Math.min(1.15, (length / (columns + 1)) * 0.55);
        for (let row = 0; row < floors; row++) {
          const y = 0.95 + row * 3.05;
          if (y + 1.15 > height - 0.25) break;
          for (let column = 0; column < columns; column++) {
            if (windowPositions.length / 12 >= 24000) break;
            const t = (column + 1) / (columns + 1);
            const cx = a.x + dx * t + nx * 0.035;
            const cz = a.z + dz * t + nz * 0.035;
            const leftX = cx - ux * windowWidth / 2, leftZ = cz - uz * windowWidth / 2;
            const rightX = cx + ux * windowWidth / 2, rightZ = cz + uz * windowWidth / 2;
            const vertex = windowPositions.length / 3;
            windowPositions.push(
              leftX, y, leftZ,
              rightX, y, rightZ,
              rightX, y + 1.15, rightZ,
              leftX, y + 1.15, leftZ
            );
            windowIndices.push(vertex, vertex + 1, vertex + 2, vertex, vertex + 2, vertex + 3);
          }
        }
      }

      // Retain conservative collision boxes for ordinary building-sized footprints.
      if (width < 120 && depth < 120) {
        const collider = this.RAPIER.ColliderDesc.cuboid(width / 2, height / 2, depth / 2)
          .setTranslation((minX + maxX) / 2, height / 2, (minZ + maxZ) / 2)
          .setFriction(0.8);
        this.physics.createCollider(collider, colliderBody);
      }
      built++;
    }

    if (windowPositions.length) {
      const windowGeometry = new THREE.BufferGeometry();
      windowGeometry.setAttribute('position', new THREE.Float32BufferAttribute(windowPositions, 3));
      windowGeometry.setIndex(windowIndices);
      windowGeometry.computeVertexNormals();
      this.group.add(new THREE.Mesh(windowGeometry, windowMaterial));
    }
    this.buildingCount = built;
  }

  findSpawn() {
    let best = null;
    for (const segment of this.roadSegments) {
      const candidate = distanceToSegmentOrigin(segment.a, segment.b);
      if (!best || candidate.distance < best.distance) best = { ...candidate, width: segment.width };
    }
    if (!best) return { x: 0, z: 0, yaw: -Math.PI / 2 };
    const length = Math.hypot(best.dx, best.dz) || 1;
    const dx = best.dx / length, dz = best.dz / length;
    // Rapier and the aligned car model both face local +X.
    return { x: best.x, z: best.z, yaw: Math.atan2(-dz, dx) };
  }
}
