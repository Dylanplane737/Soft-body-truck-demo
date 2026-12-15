import * as THREE from 'three';

const ROAD_WIDTH = {
  motorway: 15, trunk: 13, primary: 11, secondary: 9,
  tertiary: 8, unclassified: 7, residential: 7,
  living_street: 6, service: 5, road: 6
};
const ROAD_TYPES = Object.keys(ROAD_WIDTH).join('|');
const BUILDING_COLORS = [0xc5c1b7, 0xb7c2c8, 0xc9b79e, 0x969f9c, 0xd0cfc7, 0xaab3bd];

function localPoint(lat, lon, origin) {
  const radius = 6378137;
  return {
    x: (lon - origin.lon) * Math.PI / 180 * radius * Math.cos(origin.lat * Math.PI / 180),
    z: -(lat - origin.lat) * Math.PI / 180 * radius
  };
}
function distanceToSegmentOrigin(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, -(a.x * dx + a.z * dz) / (dx * dx + dz * dz || 1)));
  return { x: a.x + dx * t, z: a.z + dz * t, dx, dz, distance: Math.hypot(a.x + dx * t, a.z + dz * t) };
}
function buildingHeight(tags) {
  const rawHeight = parseFloat(String(tags.height || '').replace(/[^0-9.]/g, ''));
  if (Number.isFinite(rawHeight) && rawHeight >= 3 && rawHeight <= 180) return rawHeight;
  const levels = parseFloat(tags['building:levels'] || '');
  if (Number.isFinite(levels) && levels > 0 && levels <= 45) return levels * 3.1;
  const kind = String(tags.building || '');
  if (kind === 'industrial' || kind === 'warehouse') return 9;
  if (kind === 'apartments' || kind === 'commercial') return 15;
  return 6 + (Number(tags.id || 0) % 5) * 1.5;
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
  }

  async load(query, onStatus = () => {}) {
    const place = query && typeof query === 'object' ? query : await this.findPlace(query);
    const lat = Number(place.lat);
    const lon = Number(place.lon);
    const displayName = place.display_name.split(',').slice(0, 3).join(',');

    // Roads are the essential data. Request them first and keep the query small.
    onStatus('Downloading real streets', 'Loading the road network around ' + displayName + '…');
    const roads = await this.fetchWays(
      '[out:json][timeout:25];way(around:720,' + lat + ',' + lon + ')["highway"~"^(' + ROAD_TYPES + ')$"];out geom 1400;',
      lat, lon, onStatus, 'roads', 4, true
    );
    if (!roads.length) throw new Error('The map service returned no roads for this area. Try searching for a nearby city centre.');

    // Building footprints are optional: a busy building query must never block driving.
    let buildings = [];
    try {
      onStatus('Building the city', 'Roads are ready. Loading nearby building footprints…');
      buildings = await this.fetchWays(
        '[out:json][timeout:18];way(around:380,' + lat + ',' + lon + ')["building"];out geom 180;',
        lat, lon, onStatus, 'buildings', 2
      );
    } catch (error) {
      console.warn('Building footprints unavailable; continuing with roads:', error);
      onStatus('Finishing the city', 'Roads loaded. Some building footprints could not be reached, so the game is continuing without them.');
    }

    // Only replace the previous world after the required road data is ready.
    this.clear();
    this.origin = { lat, lon };
    this.label = place.display_name;
    this.roadSegments = [];
    this.roadCount = roads.length;
    this.buildingCount = 0;

    this.addGround();
    this.addRoads(roads);
    if (buildings.length) this.addBuildings(buildings);
    return {
      name: place.display_name,
      roads: this.roadCount,
      buildings: this.buildingCount,
      spawn: this.findSpawn()
    };
  }

  async findPlace(query) {
    const key = query.trim().toLowerCase();
    if (this.placeCache.has(key)) return this.placeCache.get(key);

    // Photon is a browser-friendly OSM geocoder. Keep Nominatim as a fallback.
    try {
      const url = 'https://photon.komoot.io/api/?limit=1&q=' + encodeURIComponent(query);
      const response = await fetch(url, { headers: { 'Accept': 'application/json' }, signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw new Error('Photon returned HTTP ' + response.status);
      const json = await response.json();
      const feature = json.features && json.features[0];
      const coordinates = feature && feature.geometry && feature.geometry.coordinates;
      if (coordinates && Number.isFinite(coordinates[0]) && Number.isFinite(coordinates[1])) {
        const p = feature.properties || {};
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
    if (!data.length) throw new Error('No matching place found. Try adding a state or country.');
    this.placeCache.set(key, data[0]);
    return data[0];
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
        );
        if (requireResults && ways.length === 0) {
          throw new Error('server returned no road features for this region; trying another provider');
        }
        this.lastWorkingEndpoint = endpoint;
        return ways;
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
        if (Array.isArray(object.material)) object.material.forEach(material => material.dispose());
        else object.material.dispose();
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

  addGround() {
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
  }

  addRoads(ways) {
    const positions = [];
    const colors = [];
    const indices = [];
    const markingPositions = [];
    const colliderBody = this.addFixedBody();
    let vertex = 0;
    let segmentTotal = 0;

    for (const way of ways) {
      if (segmentTotal >= 3200) break;
      const points = way.geometry.map(point => localPoint(point.lat, point.lon, this.origin));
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
        const collider = this.RAPIER.ColliderDesc.cuboid(width / 2, 0.10, length / 2)
          .setTranslation((a.x + b.x) / 2, 0.015, (a.z + b.z) / 2)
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
    const colliderBody = this.addFixedBody();
    const materials = BUILDING_COLORS.map(color => new THREE.MeshStandardMaterial({ color, roughness: 0.92 }));
    let built = 0;
    for (const way of ways) {
      if (built >= 420 || way.geometry.length < 4 || way.geometry.length > 90) continue;
      const points = way.geometry.map(point => localPoint(point.lat, point.lon, this.origin));
      const first = points[0], last = points[points.length - 1];
      if (Math.hypot(first.x - last.x, first.z - last.z) > 1.5) continue;

      const shape = new THREE.Shape();
      shape.moveTo(points[0].x, -points[0].z);
      for (let i = 1; i < points.length; i++) shape.lineTo(points[i].x, -points[i].z);
      shape.closePath();

      const height = buildingHeight(way.tags);
      let geometry;
      try {
        geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: 1 });
        geometry.rotateX(-Math.PI / 2);
      } catch (error) {
        console.warn('Skipping malformed building footprint:', error);
        continue;
      }
      const colorIndex = Math.abs(Number(way.id) || built) % materials.length;
      const mesh = new THREE.Mesh(geometry, materials[colorIndex]);
      mesh.position.y = 0;
      this.group.add(mesh);

      const xs = points.map(point => point.x), zs = points.map(point => point.z);
      const minX = Math.min(...xs), maxX = Math.max(...xs);
      const minZ = Math.min(...zs), maxZ = Math.max(...zs);
      const width = maxX - minX, depth = maxZ - minZ;
      if (width > 2 && depth > 2 && width < 120 && depth < 120) {
        const collider = this.RAPIER.ColliderDesc.cuboid(width / 2, height / 2, depth / 2)
          .setTranslation((minX + maxX) / 2, height / 2, (minZ + maxZ) / 2)
          .setFriction(0.8);
        this.physics.createCollider(collider, colliderBody);
      }
      built++;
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
    return { x: best.x, z: best.z, yaw: Math.atan2(dz, -dx) };
  }
}
