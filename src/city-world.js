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
  }

  async load(query, onStatus = () => {}) {
    const place = await this.findPlace(query);
    onStatus('Downloading real streets', 'Loading OpenStreetMap road and building geometry around ' + place.display_name.split(',').slice(0, 3).join(',') + '…');
    const elements = await this.fetchMap(Number(place.lat), Number(place.lon));
    const roads = elements.filter(e => e.type === 'way' && e.tags && e.tags.highway && Array.isArray(e.geometry));
    const buildings = elements.filter(e => e.type === 'way' && e.tags && e.tags.building && Array.isArray(e.geometry));
    if (!roads.length) throw new Error('No mapped roads were returned for this area. Try a nearby city centre.');

    this.clear();
    this.origin = { lat: Number(place.lat), lon: Number(place.lon) };
    this.label = place.display_name;
    this.roadSegments = [];
    this.roadCount = roads.length;
    this.buildingCount = 0;

    this.addGround();
    this.addRoads(roads);
    this.addBuildings(buildings);
    return {
      name: place.display_name,
      roads: this.roadCount,
      buildings: this.buildingCount,
      spawn: this.findSpawn()
    };
  }

  async findPlace(query) {
    const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=' + encodeURIComponent(query);
    const response = await fetch(url, { headers: { 'Accept': 'application/json', 'Accept-Language': 'en' } });
    if (!response.ok) throw new Error('Place search failed (HTTP ' + response.status + ').');
    const data = await response.json();
    if (!data.length) throw new Error('No matching place found. Try adding a state, region or country.');
    return data[0];
  }

  async fetchMap(lat, lon) {
    const query = '[out:json][timeout:35];(way(around:1250,' + lat + ',' + lon + ')["highway"~"^(' + ROAD_TYPES + ')$"];way(around:850,' + lat + ',' + lon + ')["building"];);out geom;';
    const endpoints = [
      'https://overpass-api.de/api/interpreter?data=',
      'https://overpass.kumi.systems/api/interpreter?data=',
      'https://overpass.nchc.org.tw/api/interpreter?data='
    ];
    let lastError = null;
    for (const endpoint of endpoints) {
      try {
        const response = await fetch(endpoint + encodeURIComponent(query), { headers: { 'Accept': 'application/json' }, signal: AbortSignal.timeout(45000) });
        if (!response.ok) throw new Error('Map server returned HTTP ' + response.status);
        const json = await response.json();
        if (!Array.isArray(json.elements)) throw new Error('Map server response was incomplete.');
        return json.elements;
      } catch (error) {
        lastError = error;
      }
    }
    throw new Error('The OpenStreetMap data servers could not be reached. ' + (lastError?.message || 'Please try again.'));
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

    for (const way of ways) {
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
        if (['motorway', 'trunk', 'primary', 'secondary'].includes(way.tags.highway)) {
          const dashLength = 5.5, gap = 7;
          for (let d = 3; d < length - 2; d += dashLength + gap) {
            const end = Math.min(length - 1, d + dashLength);
            const ux = dx / length, uz = dz / length;
            const px = -uz * 0.055, pz = ux * 0.055;
            const sx = a.x + ux * d, sz = a.z + uz * d;
            const ex = a.x + ux * end, ez = a.z + uz * end;
            markingPositions.push(sx + px, 0.04, sz + pz, sx - px, 0.04, sz - pz);
            markingPositions.push(ex + px, 0.04, ez + pz, ex - px, 0.04, ez - pz);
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
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: 1 });
      geometry.rotateX(-Math.PI / 2);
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
