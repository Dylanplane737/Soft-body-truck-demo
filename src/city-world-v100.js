import * as THREE from 'three';

const ROAD_WIDTH = {
  motorway: 15, trunk: 13, primary: 11, secondary: 9,
  tertiary: 8, unclassified: 7, residential: 7,
  living_street: 6, service: 5, road: 6,
  motorway_link: 7, trunk_link: 7, primary_link: 6.5,
  secondary_link: 6, tertiary_link: 5.5, track: 4.2
};
const ROAD_TYPES = Object.keys(ROAD_WIDTH).join('|');
const STREAM_CHUNK_METERS = 1200;
const STREAM_QUERY_RADIUS = 850;
const BUILDING_COLORS = [0xc5c1b7, 0xb7c2c8, 0xc9b79e, 0x969f9c, 0xd0cfc7, 0xaab3bd];

function createSurfaceTexture(kind) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const palettes = {
    asphalt: [224, 226, 228, 26], concrete: [224, 222, 214, 13],
    grass: [232, 237, 220, 20], facade: [245, 240, 230, 10], roof: [218, 213, 205, 24]
  };
  const [base, spread] = palettes[kind] ? [palettes[kind].slice(0, 3), palettes[kind][3]] : [[220, 220, 220], 12];
  let seed = kind.split('').reduce((sum, char) => sum * 31 + char.charCodeAt(0), 17) >>> 0;
  const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const pixels = context.createImageData(256, 256);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const grain = (random() - 0.5) * spread;
    const fleck = random() > 0.994 ? (random() - 0.5) * spread * 2 : 0;
    pixels.data[i] = Math.max(0, Math.min(255, base[0] + grain + fleck));
    pixels.data[i + 1] = Math.max(0, Math.min(255, base[1] + grain + fleck));
    pixels.data[i + 2] = Math.max(0, Math.min(255, base[2] + grain + fleck));
    pixels.data[i + 3] = 255;
  }
  context.putImageData(pixels, 0, 0);
  context.save();
  if (kind === 'facade') {
    context.strokeStyle = 'rgba(75, 68, 57, 0.12)'; context.lineWidth = 1;
    for (let y = 24; y < 256; y += 24) {
      context.beginPath(); context.moveTo(0, y + 0.5); context.lineTo(256, y + 0.5); context.stroke();
    }
    context.strokeStyle = 'rgba(255, 255, 255, 0.20)';
    for (let y = 12; y < 256; y += 24) {
      context.beginPath(); context.moveTo(0, y + 0.5); context.lineTo(256, y + 0.5); context.stroke();
    }
  } else if (kind === 'roof') {
    context.strokeStyle = 'rgba(55, 48, 44, 0.34)'; context.lineWidth = 2;
    for (let y = 22; y < 256; y += 32) {
      context.beginPath(); context.moveTo(0, y); context.lineTo(256, y); context.stroke();
      const offset = ((Math.floor(y / 32) % 2) * 20);
      for (let x = offset; x < 256; x += 40) {
        context.beginPath(); context.moveTo(x, y - 10); context.lineTo(x, y + 22); context.stroke();
      }
    }
  } else if (kind === 'concrete') {
    context.strokeStyle = 'rgba(92, 95, 91, 0.12)'; context.lineWidth = 1;
    [64, 192].forEach(x => { context.beginPath(); context.moveTo(x, 0); context.lineTo(x, 256); context.stroke(); });
    [96, 224].forEach(y => { context.beginPath(); context.moveTo(0, y); context.lineTo(256, y); context.stroke(); });
  } else if (kind === 'asphalt') {
    context.strokeStyle = 'rgba(70, 74, 77, 0.10)'; context.lineWidth = 1;
    context.beginPath(); context.moveTo(18, 65); context.lineTo(62, 78); context.lineTo(84, 72); context.stroke();
    context.beginPath(); context.moveTo(166, 188); context.lineTo(202, 178); context.lineTo(224, 194); context.stroke();
  } else {
    context.fillStyle = 'rgba(87, 112, 65, 0.13)';
    for (let i = 0; i < 90; i++) {
      const x = random() * 256, y = random() * 256, size = 1 + random() * 2;
      context.fillRect(x, y, size, size);
    }
  }
  context.restore();
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping; texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4; texture.needsUpdate = true;
  return texture;
}

function applyPlanarUVs(geometry, metersPerTile = 8) {
  const position = geometry.getAttribute('position');
  if (!position) return;
  const uvs = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    uvs[i * 2] = position.getX(i) / metersPerTile;
    uvs[i * 2 + 1] = position.getZ(i) / metersPerTile;
  }
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
}

function applyFacadeUVs(geometry) {
  const position = geometry.getAttribute('position');
  if (!position) return;
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
  const normal = geometry.getAttribute('normal');
  const uvs = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const nx = normal ? Math.abs(normal.getX(i)) : 0;
    const ny = normal ? Math.abs(normal.getY(i)) : 0;
    const nz = normal ? Math.abs(normal.getZ(i)) : 0;
    let u, v;
    if (ny > 0.58) { u = position.getX(i) / 7; v = position.getZ(i) / 7; }
    else if (nx > nz) { u = position.getZ(i) / 6; v = position.getY(i) / 3.2; }
    else { u = position.getX(i) / 6; v = position.getY(i) / 3.2; }
    uvs[i * 2] = u; uvs[i * 2 + 1] = v;
  }
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
}
function parseMetricLength(value) {
  if (value === null || value === undefined || value === '') return null;
  const text = String(value).trim().toLowerCase();
  const number = parseFloat(text.replace(/,/g, '.'));
  if (!Number.isFinite(number) || number <= 0) return null;
  if (/(?:ft|feet|foot|')/.test(text)) return number * 0.3048;
  return number;
}

function roadLaneLayout(tags = {}) {
  const highway = String(tags.highway || 'road').toLowerCase();
  const oneWay = /^(yes|1|true|-1|reverse)$/.test(String(tags.oneway || '').toLowerCase());
  const readLanes = value => {
    const parsed = parseInt(String(value || ''), 10);
    return Number.isFinite(parsed) && parsed > 0 ? Math.min(8, parsed) : null;
  };
  const explicitForward = readLanes(tags['lanes:forward']);
  const explicitBackward = readLanes(tags['lanes:backward']);
  let lanes = readLanes(tags.lanes);
  if (explicitForward !== null || explicitBackward !== null) {
    lanes = (explicitForward || 0) + (explicitBackward || 0);
  }
  if (lanes === null) {
    const defaults = {
      motorway: oneWay ? 2 : 4, trunk: 2, primary: 2, secondary: 2,
      tertiary: 2, unclassified: 2, residential: 2,
      living_street: 1, service: 1, road: 2,
      motorway_link: 1, trunk_link: 1, primary_link: 1,
      secondary_link: 1, tertiary_link: 1, track: 1
    };
    lanes = defaults[highway] || 2;
  }
  lanes = Math.max(1, Math.min(8, lanes));

  const taggedWidth = parseMetricLength(tags.width);
  const fallbackWidth = ROAD_WIDTH[highway] || 6;
  const major = /^(motorway|trunk|primary|secondary)$/.test(highway);
  const estimatedWidth = lanes * 3.25 + (major ? 1.15 : 0.45);
  const hasExplicitLaneData = readLanes(tags.lanes) !== null ||
    explicitForward !== null || explicitBackward !== null;
  const estimatedOrDefault = hasExplicitLaneData ? estimatedWidth : Math.max(fallbackWidth, estimatedWidth);
  const width = THREE.MathUtils.clamp(taggedWidth || estimatedOrDefault, 3.2, 27);
  lanes = Math.max(1, Math.min(lanes, Math.floor(width / 2.55)));

  let backwardLanes, forwardLanes;
  if (oneWay) {
    backwardLanes = 0;
    forwardLanes = lanes;
  } else {
    backwardLanes = explicitBackward ?? Math.ceil(lanes / 2);
    forwardLanes = explicitForward ?? Math.floor(lanes / 2);
    if (backwardLanes + forwardLanes !== lanes) {
      backwardLanes = Math.ceil(lanes / 2);
      forwardLanes = Math.floor(lanes / 2);
    }
  }
  return { highway, oneWay, lanes, width, laneWidth: width / lanes,
    backwardLanes, forwardLanes, major };
}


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

function isResidentialBuilding(tags = {}) {
  const building = String(tags.building || '').toLowerCase();
  const use = String(tags['building:use'] || tags.use || '').toLowerCase();
  return /^(house|detached|semidetached_house|bungalow|terrace|residential|cabin)$/.test(building) ||
    use === 'residential' || tags.residential === 'yes';
}

function isShedBuilding(tags = {}) {
  return String(tags.building || '').toLowerCase() === 'shed' ||
    String(tags['building:use'] || tags.use || '').toLowerCase() === 'shed';
}

function isGarageBuilding(tags = {}) {
  return /^(garage|garages|carport|hut)$/.test(String(tags.building || '').toLowerCase());
}

// Simplify a footprint and estimate its principal orientation in one linear pass.
// The oriented dimensions work for rotated houses, unlike the old world-axis box.
function analyzeFootprint(input) {
  let points = Array.isArray(input) ? input.map(point => ({ x: Number(point.x), z: Number(point.z) })) : [];
  points = points.filter(point => Number.isFinite(point.x) && Number.isFinite(point.z));
  if (points.length > 2 && Math.hypot(
    points[0].x - points[points.length - 1].x,
    points[0].z - points[points.length - 1].z
  ) < 1e-4) points.pop();

  const deduplicated = [];
  for (const point of points) {
    const previous = deduplicated[deduplicated.length - 1];
    if (!previous || Math.hypot(point.x - previous.x, point.z - previous.z) > 0.12) {
      deduplicated.push(point);
    }
  }
  points = deduplicated;
  if (points.length < 3) return null;

  // Remove near-collinear map vertices that make roof triangulation unstable.
  let changed = true;
  let passes = 0;
  while (changed && points.length > 3 && passes++ < 3) {
    changed = false;
    const simplified = [];
    for (let i = 0; i < points.length; i++) {
      const previous = points[(i + points.length - 1) % points.length];
      const current = points[i];
      const next = points[(i + 1) % points.length];
      const ax = current.x - previous.x, az = current.z - previous.z;
      const bx = next.x - current.x, bz = next.z - current.z;
      const aLength = Math.hypot(ax, az), bLength = Math.hypot(bx, bz);
      const cross = Math.abs(ax * bz - az * bx);
      const dot = ax * bx + az * bz;
      if (aLength > 0.01 && bLength > 0.01 &&
        cross / (aLength * bLength) < 0.018 && dot > 0) {
        changed = true;
        continue;
      }
      simplified.push(current);
    }
    if (simplified.length >= 3) points = simplified;
    else break;
  }

  let twiceArea = 0;
  let meanX = 0, meanZ = 0;
  for (let i = 0; i < points.length; i++) {
    const point = points[i], next = points[(i + 1) % points.length];
    twiceArea += point.x * next.z - next.x * point.z;
    meanX += point.x;
    meanZ += point.z;
  }
  const area = Math.abs(twiceArea) / 2;
  meanX /= points.length;
  meanZ /= points.length;
  if (area < 2) return null;

  let xx = 0, zz = 0, xz = 0;
  for (const point of points) {
    const dx = point.x - meanX, dz = point.z - meanZ;
    xx += dx * dx;
    zz += dz * dz;
    xz += dx * dz;
  }
  const angle = 0.5 * Math.atan2(2 * xz, xx - zz);
  let axisX = Math.cos(angle), axisZ = Math.sin(angle);
  let normalX = -axisZ, normalZ = axisX;
  let minAlong = Infinity, maxAlong = -Infinity;
  let minAcross = Infinity, maxAcross = -Infinity;
  for (const point of points) {
    const along = axisX * point.x + axisZ * point.z;
    const across = normalX * point.x + normalZ * point.z;
    minAlong = Math.min(minAlong, along); maxAlong = Math.max(maxAlong, along);
    minAcross = Math.min(minAcross, across); maxAcross = Math.max(maxAcross, across);
  }
  let longSpan = maxAlong - minAlong;
  let shortSpan = maxAcross - minAcross;
  if (shortSpan > longSpan) {
    const oldAxisX = axisX, oldAxisZ = axisZ;
    axisX = normalX; axisZ = normalZ;
    normalX = -oldAxisX; normalZ = -oldAxisZ;
    const oldMin = minAlong, oldMax = maxAlong;
    minAlong = minAcross; maxAlong = maxAcross;
    minAcross = -oldMax; maxAcross = -oldMin;
    longSpan = maxAlong - minAlong;
    shortSpan = maxAcross - minAcross;
  }
  const rectangleArea = longSpan * shortSpan;
  const rectangularity = rectangleArea > 0 ? Math.min(1, area / rectangleArea) : 0;
  return { points, area, axisX, axisZ, normalX, normalZ, minAcross, maxAcross,
    longSpan, shortSpan, rectangularity, aspectRatio: shortSpan > 0 ? longSpan / shortSpan : Infinity };
}

function isChurchBuilding(tags = {}) {
  return /^(church|chapel|cathedral|mosque|synagogue|temple|religious)$/.test(
    String(tags.building || '').toLowerCase()
  ) || tags.amenity === 'place_of_worship';
}
function pointInPolygon(x, z, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if (((a.z > z) !== (b.z > z)) &&
      x < (b.x - a.x) * (z - a.z) / ((b.z - a.z) || 1e-9) + a.x) inside = !inside;
  }
  return inside;
}
function distanceToPolygonEdge(x, z, polygon) {
  let best = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = THREE.MathUtils.clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    best = Math.min(best, Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t)));
  }
  return best;
}
function distanceToRoadEdge(x, z, segments) {
  let best = Infinity;
  for (const segment of segments) {
    const dx = segment.b.x - segment.a.x, dz = segment.b.z - segment.a.z;
    const t = THREE.MathUtils.clamp(((x - segment.a.x) * dx + (z - segment.a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    const distance = Math.hypot(x - (segment.a.x + dx * t), z - (segment.a.z + dz * t));
    best = Math.min(best, distance - segment.width / 2);
  }
  return best;
}
function groundHeightAt(terrain, roads, x, z) {
  if (!terrain) return 0;
  const nearestRoad = distanceToRoads(x, z, roads);
  const t = THREE.MathUtils.clamp((nearestRoad - 9) / 34, 0, 1);
  const blend = t * t * (3 - 2 * t);
  return -0.045 + THREE.MathUtils.clamp(interpolateTerrain(terrain, x, z), -75, 75) * blend;
}

function clipPolygonAtProjection(points, normalX, normalZ, ridge, keepLower) {
  if (!Array.isArray(points) || points.length < 3) return [];
  const result = [];
  const isInside = value => keepLower ? value <= ridge + 1e-8 : value >= ridge - 1e-8;
  let previous = points[points.length - 1];
  let previousProjection = normalX * previous.x + normalZ * previous.z;
  let previousInside = isInside(previousProjection);

  for (const current of points) {
    const currentProjection = normalX * current.x + normalZ * current.z;
    const currentInside = isInside(currentProjection);
    if (currentInside !== previousInside) {
      const denominator = currentProjection - previousProjection;
      const t = Math.abs(denominator) < 1e-10 ? 0 : (ridge - previousProjection) / denominator;
      result.push({
        x: previous.x + (current.x - previous.x) * t,
        z: previous.z + (current.z - previous.z) * t
      });
    }
    if (currentInside) result.push({ x: current.x, z: current.z });
    previous = current;
    previousProjection = currentProjection;
    previousInside = currentInside;
  }

  const cleaned = [];
  for (const point of result) {
    const last = cleaned[cleaned.length - 1];
    if (!last || Math.hypot(point.x - last.x, point.z - last.z) > 1e-5) cleaned.push(point);
  }
  if (cleaned.length > 2 && Math.hypot(
    cleaned[0].x - cleaned[cleaned.length - 1].x,
    cleaned[0].z - cleaned[cleaned.length - 1].z
  ) < 1e-5) cleaned.pop();
  return cleaned.length >= 3 ? cleaned : [];
}

function makeFlatRoofGeometry(footprint, eaveY) {
  const info = analyzeFootprint(footprint);
  if (!info) return null;
  const shape = new THREE.Shape();
  shape.moveTo(info.points[0].x, -info.points[0].z);
  for (let i = 1; i < info.points.length; i++) shape.lineTo(info.points[i].x, -info.points[i].z);
  shape.closePath();
  const geometry = new THREE.ShapeGeometry(shape);
  geometry.rotateX(-Math.PI / 2);
  const positions = geometry.getAttribute('position');
  for (let i = 0; i < positions.count; i++) positions.setY(i, eaveY + 0.035);
  positions.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

function makePitchedRoofGeometries(footprint, eaveY, rise, shapeHint = '') {
  const info = analyzeFootprint(footprint);
  if (!info) return [];
  const hint = String(shapeHint || '').toLowerCase();
  const flatRoof = () => {
    const geometry = makeFlatRoofGeometry(info.points, eaveY);
    return geometry ? [geometry] : [];
  };

  // Irregular/L-shaped outlines and explicitly flat roofs get a clean footprint-matched
  // cap instead of a stretched or self-crossing gable.
  if (hint === 'flat' || hint === 'skillion' || info.rectangularity < 0.78 ||
    info.longSpan < 3.2 || info.shortSpan < 1.8) {
    return flatRoof();
  }

  const points = info.points;
  const normalX = info.normalX, normalZ = info.normalZ;
  const minProjection = info.minAcross, maxProjection = info.maxAcross;
  const halfWidth = (maxProjection - minProjection) / 2;
  if (halfWidth < 0.85) return flatRoof();
  const ridge = (minProjection + maxProjection) / 2;

  const buildHalfRoof = keepLower => {
    const clipped = clipPolygonAtProjection(points, normalX, normalZ, ridge, keepLower);
    if (clipped.length < 3) return null;
    const shape = new THREE.Shape();
    shape.moveTo(clipped[0].x, -clipped[0].z);
    for (let i = 1; i < clipped.length; i++) shape.lineTo(clipped[i].x, -clipped[i].z);
    shape.closePath();
    const geometry = new THREE.ShapeGeometry(shape);
    geometry.rotateX(-Math.PI / 2);
    const positions = geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i), z = positions.getZ(i);
      const projection = normalX * x + normalZ * z;
      const slope = THREE.MathUtils.clamp(1 - Math.abs(projection - ridge) / halfWidth, 0, 1);
      positions.setY(i, eaveY + rise * slope);
    }
    positions.needsUpdate = true;
    geometry.computeVertexNormals();
    return geometry;
  };

  const halves = [buildHalfRoof(true), buildHalfRoof(false)].filter(Boolean);
  // Never leave a house roofless because an outline could not be split cleanly.
  return halves.length === 2 ? halves : flatRoof();
}

function buildingHeight(tags, featureId = 0) {
  const kind = String(tags.building || '').toLowerCase();
  const seed = Math.abs(Number.parseInt(String(featureId), 10) || 0);
  const variation = (seed % 7) * 0.55;

  // Outbuildings should stay low even when OSM has no height tag.
  // A shed is deliberately capped here so fallback heights cannot turn it into a house.
  if (isShedBuilding(tags)) return 2.45 + (seed % 4) * 0.08;
  if (isGarageBuilding(tags)) return 2.6 + (seed % 4) * 0.08;

  const heightText = String(tags.height || '').trim();
  const rawHeight = parseFloat(heightText.replace(/[^0-9.]/g, ''));
  const heightMeters = /(?:ft|feet|')/i.test(heightText) ? rawHeight * 0.3048 : rawHeight;
  if (Number.isFinite(heightMeters) && heightMeters >= 3 && heightMeters <= 180) return heightMeters;

  const levels = parseFloat(tags['building:levels'] || '');
  if (Number.isFinite(levels) && levels > 0 && levels <= 45) return levels * 3.1;

  if (kind === 'industrial' || kind === 'warehouse') return 8.5 + variation;
  if (['church', 'chapel', 'cathedral', 'mosque', 'synagogue', 'temple', 'religious'].includes(kind)) return 10.5 + variation;
  if (['apartments', 'commercial', 'office', 'hotel', 'hospital'].includes(kind)) return 12 + variation * 1.5;
  if (['school', 'university', 'civic', 'public', 'government'].includes(kind)) return 9 + variation;
  if (['house', 'detached', 'residential', 'semidetached_house', 'terrace', 'bungalow', 'cabin'].includes(kind)) return 5.5 + variation * 0.7;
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
    this.roadPaths = [];
    this.origin = null;
    this.label = '';
    this.roadCount = 0;
    this.buildingCount = 0;
    this.treeCount = 0;
    this.parkingCount = 0;
    this.parkCount = 0;
    this.waterCount = 0;
    this.churchCount = 0;
    this.schoolCount = 0;
    this.buildingFootprints = [];
    this.residentialYards = [];
    this.parkingPolygons = [];
    this.placeCache = new Map();
    this.terrainCache = new Map();
    this.buildingTileCache = new Map();
    this.buildingTilePending = new Map();
    this.buildingTileTemplatePromise = null;
    this.lastTerrainRequestAt = 0;
    this.loadPhase = 'Not started';
    this.supportGround = null;
    this.supportBody = null;
    this.roadSurfaceMesh = null;
    this.roadMarkingObjects = [];
    this.streamChunks = new Map();
    this.streamSeenIds = new Set();
    this.streamPending = new Map();
    this.streamQueue = [];
    this.streamGeneration = 0;
    this.streamActive = false;
    this.streamWorker = false;
    this.streamCurrentCell = { x: 0, z: 0 };
    this.streamFailures = new Map();
    this.onStreamingStatus = null;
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
    this.stopStreaming();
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
    let roads = [];
    try {
      roads = await this.fetchWays(
        '[out:json][timeout:25];way(around:720,' + lat + ',' + lon + ')["highway"~"^(' + ROAD_TYPES + ')$"];out geom 2200;',
        lat, lon, onStatus, 'roads', 4, true
      );
    } catch (overpassError) {
      console.warn('All Overpass road endpoints failed; using OpenFreeMap transportation tiles:', overpassError);
      onStatus('Using vector-tile road fallback',
        'OpenStreetMap query servers are unavailable. Loading roads from OpenFreeMap vector tiles…');
      try {
        roads = await this.fetchVectorTileRoads(lat, lon, 1050, onStatus);
      } catch (tileError) {
        throw new Error('Road download failed. Overpass: ' +
          (overpassError && overpassError.message ? overpassError.message : String(overpassError)) +
          ' · OpenFreeMap vector tiles: ' +
          (tileError && tileError.message ? tileError.message : String(tileError)));
      }
      if (!roads.length) {
        throw new Error('Overpass servers were unavailable and OpenFreeMap returned no road lines for this area. Try a nearby city centre or reload later.');
      }
    }
    if (!roads.length) throw new Error('The map services returned no roads for this area. Try searching for a nearby city centre.');

    this.loadPhase = 'Downloading building footprints';
    onStatus('Loading building footprints', 'Querying detailed OpenStreetMap footprints and OpenFreeMap vector tiles in parallel…');
    const radius = 1350;
    const latDelta = radius / 111320;
    const lonDelta = radius / (111320 * Math.max(0.2, Math.cos(lat * Math.PI / 180)));
    const south = lat - latDelta;
    const north = lat + latDelta;
    const west = lon - lonDelta;
    const east = lon + lonDelta;
    const bbox = [south, west, north, east].map(value => value.toFixed(6)).join(',');
    const buildingQuery = '[out:json][timeout:25];(' +
      'way(around:' + radius + ',' + lat + ',' + lon + ')["building"];' +
      'relation(around:' + radius + ',' + lat + ',' + lon + ')["building"];' +
      'way(around:' + radius + ',' + lat + ',' + lon + ')["building:part"];' +
      'relation(around:' + radius + ',' + lat + ',' + lon + ')["building:part"];' +
      'way(around:' + radius + ',' + lat + ',' + lon + ')["amenity"~"^(school|college|university|kindergarten|place_of_worship)$"];' +
      'relation(around:' + radius + ',' + lat + ',' + lon + ')["amenity"~"^(school|college|university|kindergarten|place_of_worship)$"];' +
      'way(around:' + radius + ',' + lat + ',' + lon + ')["landuse"="education"];' +
      'relation(around:' + radius + ',' + lat + ',' + lon + ')["landuse"="education"];' +
      'node(around:' + radius + ',' + lat + ',' + lon + ')["amenity"~"^(school|college|university|kindergarten|place_of_worship)$"];' +
      ');out geom(' + bbox + ') 2400;';
    const [overpassBuildings, vectorBuildings] = await Promise.all([
      this.fetchWays(buildingQuery, lat, lon, onStatus, 'buildings', 3, true)
        .catch(error => { console.warn('Overpass building footprints unavailable:', error); return []; }),
      this.fetchVectorTileBuildings(lat, lon, radius, onStatus)
        .catch(error => { console.warn('OpenFreeMap vector building tiles unavailable:', error); return []; })
    ]);
    const buildings = this.mergeBuildingFeatures(overpassBuildings, vectorBuildings);


    // Do not synthesize a school boundary from a POI coordinate. Keep the
    // OSM campus way and mapped building footprints as the only geometry.

    let surfaceFeatures = [];
    try {
      this.loadPhase = 'Downloading parks, parking, trees, and worship sites';
      onStatus('Adding neighborhood details', 'Looking for water, parks, trees, parking areas, and churches…');
      const featureQuery = '[out:json][timeout:22];(' +
        'way(around:1100,' + lat + ',' + lon + ')["amenity"~"^(parking|place_of_worship)$"];' +
        'relation(around:1100,' + lat + ',' + lon + ')["amenity"~"^(parking|place_of_worship)$"];' +
        'way(around:1100,' + lat + ',' + lon + ')["parking"="surface"];' +
        'relation(around:1100,' + lat + ',' + lon + ')["parking"="surface"];' +
        'way(around:1100,' + lat + ',' + lon + ')["leisure"~"^(park|garden)$"];' +
        'relation(around:1100,' + lat + ',' + lon + ')["leisure"~"^(park|garden)$"];' +
        'way(around:1100,' + lat + ',' + lon + ')["landuse"~"^(forest|grass|meadow|village_green|recreation_ground|reservoir)$"];' +
        'relation(around:1100,' + lat + ',' + lon + ')["landuse"~"^(forest|grass|meadow|village_green|recreation_ground|reservoir)$"];' +
        'way(around:1100,' + lat + ',' + lon + ')["natural"~"^(wood|tree_row|water)$"];' +
        'relation(around:1100,' + lat + ',' + lon + ')["natural"~"^(wood|water)$"];' +
        'way(around:1100,' + lat + ',' + lon + ')["waterway"~"^(river|canal|stream|ditch|riverbank)$"];' +
        'relation(around:1100,' + lat + ',' + lon + ')["waterway"="riverbank"];' +
        'way(around:1100,' + lat + ',' + lon + ')["water"~"^(lake|pond|reservoir|basin)$"];' +
        'node(around:1100,' + lat + ',' + lon + ')["natural"="tree"];' +
        'node(around:1100,' + lat + ',' + lon + ')["amenity"="place_of_worship"];' +
        'node(around:1100,' + lat + ',' + lon + ')["man_made"="street_lamp"];' +
        'node(around:1100,' + lat + ',' + lon + ')["highway"~"^(traffic_signals|stop|give_way)$"];' +
        'node(around:1100,' + lat + ',' + lon + ')["traffic_sign"];' +
        ');out geom 2400;';
      surfaceFeatures = await this.fetchWays(featureQuery, lat, lon, onStatus, 'features', 2, false);
    } catch (error) {
      console.warn('Neighborhood features unavailable; continuing without optional water, parks, parking, and trees:', error);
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
    this.roadPaths = [];
    this.roadCount = roads.length;
    this.buildingCount = 0;
    this.treeCount = 0;
    this.parkingCount = 0;
    this.parkCount = 0;
    this.waterCount = 0;
    this.churchCount = 0;
    this.schoolCount = 0;
    this.buildingFootprints = [];
    this.residentialYards = [];
    this.parkingPolygons = [];

    this.addRoads(roads);
    if (buildings.length) {
      this.loadPhase = 'Building building geometry';
      this.addBuildings(buildings);
    }
    this.loadPhase = 'Drawing parks and parking lots';
    try {
      this.addWorldSurfaces(surfaceFeatures, terrain);
    } catch (error) {
      console.warn('Could not render optional park and parking details; keeping the base city:', error);
      this.parkingPolygons = [];
      this.parkingCount = 0;
      this.parkCount = 0;
      this.waterCount = 0;
      this.churchCount = 0;
    }
    this.loadPhase = 'Placing trees clear of roads and parking';
    try {
      this.addTrees(surfaceFeatures, terrain);
    } catch (error) {
      console.warn('Could not place optional trees; keeping the base city:', error);
      this.treeCount = 0;
    }
    this.addRoadOverlay();
    this.addRoadFurniture(this.roadPaths,surfaceFeatures,terrain);
    this.loadPhase = 'Building terrain collider';
    this.addGround(terrain);
    this.group.traverse(object => {
      if (object.isMesh) object.receiveShadow = object.userData.noWorldShadow !== true;
    });
    this.loadPhase = 'Finding a safe spawn point';
    const spawn = this.findSpawn();
    this.loadPhase = 'Ready';
    this.seedStreamingData(roads, buildings, surfaceFeatures);
    this.streamActive = true;
    this.updateStreamingPosition(spawn.x, spawn.z);

    return {
      name: this.label,
      roads: this.roadCount,
      buildings: this.buildingCount,
      trees: this.treeCount,
      parkingLots: this.parkingCount,
      parks: this.parkCount,
      water: this.waterCount,
      churches: this.churchCount,
      schools: this.schoolCount,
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


  async getBuildingTileTemplate() {
    if (!this.buildingTileTemplatePromise) {
      this.buildingTileTemplatePromise = (async () => {
        const response = await fetch('https://tiles.openfreemap.org/planet', {
          headers: { 'Accept': 'application/json' },
          signal: AbortSignal.timeout(10000)
        });
        if (!response.ok) throw new Error('OpenFreeMap TileJSON returned HTTP ' + response.status);
        const metadata = await response.json();
        if (!Array.isArray(metadata.tiles) || !metadata.tiles[0]) {
          throw new Error('OpenFreeMap did not provide a vector-tile URL.');
        }
        return metadata.tiles[0];
      })().catch(error => {
        this.buildingTileTemplatePromise = null;
        throw error;
      });
    }
    return this.buildingTileTemplatePromise;
  }

  async loadVectorTile(x, y, z, template) {
    const key = z + '/' + x + '/' + y;
    if (this.buildingTileCache.has(key)) return this.buildingTileCache.get(key);
    if (this.buildingTilePending.has(key)) return this.buildingTilePending.get(key);

    const url = String(template)
      .replace('{z}', String(z))
      .replace('{x}', String(x))
      .replace('{y}', String(y));
    const task = new Promise((resolve, reject) => {
      let worker;
      try {
        worker = new Worker(new URL('./world/building-tile.worker.js?v=0.10.1', import.meta.url), { type: 'module' });
      } catch (error) {
        reject(error);
        return;
      }
      let settled = false;
      const finish = (callback, value) => {
        if (settled) return;
        settled = true;
        worker.terminate();
        callback(value);
      };
      worker.onmessage = event => {
        const data = event.data || {};
        if (data.error) finish(reject, new Error(data.error));
        else finish(resolve, {
          features: Array.isArray(data.features) ? data.features : [],
          roads: Array.isArray(data.roads) ? data.roads : []
        });
      };
      worker.onerror = event => finish(reject, new Error(event.message || 'Vector tile worker failed.'));
      worker.postMessage({ url, x, y, z });
    });

    this.buildingTilePending.set(key, task);
    task.then(tileData => {
      this.buildingTileCache.set(key, tileData);
      while (this.buildingTileCache.size > 48) {
        this.buildingTileCache.delete(this.buildingTileCache.keys().next().value);
      }
    }, error => {
      console.warn('Could not cache OpenFreeMap building tile ' + key + ':', error);
    }).finally(() => {
      this.buildingTilePending.delete(key);
    });
    return task;
  }

  async fetchVectorTileData(lat, lon, radius, onStatus = () => {}, label = 'map features') {
    const template = await this.getBuildingTileTemplate();
    const zoom = 14;
    const scale = 2 ** zoom;
    const latitudeDelta = radius / 111320;
    const longitudeDelta = radius /
      (111320 * Math.max(0.2, Math.cos(lat * Math.PI / 180)));
    const west = Math.max(-180, lon - longitudeDelta);
    const east = Math.min(180, lon + longitudeDelta);
    const south = Math.max(-85.05112878, lat - latitudeDelta);
    const north = Math.min(85.05112878, lat + latitudeDelta);
    const tileX = value => Math.max(0, Math.min(scale - 1,
      Math.floor((value + 180) / 360 * scale)));
    const tileY = value => {
      const radians = value * Math.PI / 180;
      const normalized = (1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2;
      return Math.max(0, Math.min(scale - 1, Math.floor(normalized * scale)));
    };
    const xMin = tileX(west), xMax = tileX(east);
    const yMin = tileY(north), yMax = tileY(south);
    const tiles = [];
    for (let y = yMin; y <= yMax; y++) {
      for (let x = xMin; x <= xMax; x++) tiles.push({ x, y, z: zoom });
    }
    if (!tiles.length) return [];
    if (tiles.length > 20) throw new Error('Vector tile request exceeded the local-area safety limit.');

    onStatus('Loading vector-tile ' + label,
      'Reading ' + tiles.length + ' OpenFreeMap tiles for ' + label + '…');

    const results = new Array(tiles.length);
    let cursor = 0;
    const workers = Math.min(3, tiles.length);
    await Promise.all(Array.from({ length: workers }, async () => {
      while (cursor < tiles.length) {
        const index = cursor++;
        const tile = tiles[index];
        try {
          results[index] = await this.loadVectorTile(tile.x, tile.y, tile.z, template);
        } catch (error) {
          console.warn('OpenFreeMap vector tile failed (' + tile.z + '/' + tile.x + '/' + tile.y + '):', error);
          results[index] = { features: [], roads: [] };
        }
      }
    }));
    return results;
  }

  filterVectorFeaturesToRadius(features, lat, lon, radius, minimumPoints = 2) {
    const withinRadius = [];
    const originCos = Math.max(0.2, Math.cos(lat * Math.PI / 180));
    for (const feature of features || []) {
      const points = cleanGeoPoints(feature?.geometry);
      if (points.length < minimumPoints) continue;
      let meanLat = 0, meanLon = 0;
      for (const point of points) {
        meanLat += Number(point.lat);
        meanLon += Number(point.lon);
      }
      meanLat /= points.length;
      meanLon /= points.length;
      const dx = (meanLon - lon) * 111320 * originCos;
      const dz = (lat - meanLat) * 111320;
      if (Math.hypot(dx, dz) <= radius * 1.55) withinRadius.push(feature);
    }
    return withinRadius;
  }

  async fetchVectorTileRoads(lat, lon, radius, onStatus = () => {}) {
    const tiles = await this.fetchVectorTileData(lat, lon, radius, onStatus, 'road network');
    const candidates = tiles.flatMap(tile => tile.roads || []);
    return this.filterVectorFeaturesToRadius(candidates, lat, lon, radius, 2);
  }

  async fetchVectorTileBuildings(lat, lon, radius, onStatus = () => {}) {
    const tiles = await this.fetchVectorTileData(lat, lon, radius, onStatus, 'building footprints');
    const candidates = tiles.flatMap(tile => tile.features || []);
    const withinRadius = this.filterVectorFeaturesToRadius(candidates, lat, lon, radius, 4);
    return this.mergeBuildingFeatures([], withinRadius);
  }

  mergeBuildingFeatures(overpassFeatures = [], vectorFeatures = []) {
    const keyFor = feature => {
      const tags = feature?.tags || {};
      const osmId = tags['dylan:osm_id'] ?? tags.osm_id ?? feature?.id;
      if (osmId !== null && osmId !== undefined && String(osmId).length) {
        const osmType = tags['dylan:osm_type'] || feature?.type || 'way';
        return 'osm:' + osmType + ':' + String(osmId);
      }
      const points = cleanGeoPoints(feature?.geometry);
      if (points.length) {
        const first = points[0], middle = points[Math.floor(points.length / 2)];
        return 'geometry:' + Number(first.lat).toFixed(6) + ':' + Number(first.lon).toFixed(6) +
          ':' + Number(middle.lat).toFixed(6) + ':' + Number(middle.lon).toFixed(6);
      }
      return null;
    };
    const merged = new Map();
    for (const feature of vectorFeatures || []) {
      const key = keyFor(feature);
      if (key) merged.set(key, feature);
    }
    // Prefer full-detail Overpass geometry whenever the same OSM feature exists in both sources.
    for (const feature of overpassFeatures || []) {
      const key = keyFor(feature);
      if (!key) continue;
      const vectorFeature = merged.get(key);
      if (!vectorFeature) {
        merged.set(key, feature);
        continue;
      }
      // Keep the higher-detail Overpass geometry, but retain useful vector-tile
      // render metadata when the OSM way does not carry its own equivalent tags.
      const tags = { ...(vectorFeature.tags || {}), ...(feature.tags || {}) };
      merged.set(key, {
        ...vectorFeature,
        ...feature,
        id: feature.id ?? vectorFeature.id,
        type: feature.type || vectorFeature.type,
        geometry: Array.isArray(feature.geometry) && feature.geometry.length
          ? feature.geometry : vectorFeature.geometry,
        tags
      });
    }
    return Array.from(merged.values()).slice(0, 1400);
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
        const requestTimeout = dataKind === 'roads' ? 30000 : dataKind === 'features' ? 15000 : 22000;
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
        const relations = (dataKind === 'buildings' || dataKind === 'features') ? json.elements.filter(element => {
          if (!element || element.type !== 'relation' || !element.tags || !Array.isArray(element.members)) return false;
          const tags = element.tags;
          if (dataKind === 'buildings') return Boolean(tags.building || tags['building:part'] ||
            /^(school|college|university|kindergarten|place_of_worship)$/.test(tags.amenity || '') ||
            tags.amenity === 'place_of_worship' || tags.landuse === 'education');
          return Boolean(tags.amenity === 'parking' || tags.amenity === 'place_of_worship' ||
            /^(park|garden)$/.test(tags.leisure || '') ||
            /^(forest|grass|meadow|village_green|recreation_ground|reservoir)$/.test(tags.landuse || '') ||
            /^(wood|water)$/.test(tags.natural || '') ||
            tags.water || tags.waterway === 'riverbank');
        }) : [];
        const buildingNodes = dataKind === 'buildings' ? json.elements.filter(element =>
          element && element.type === 'node' && element.tags &&
          /^(school|college|university|kindergarten|place_of_worship)$/.test(element.tags.amenity || '') &&
          isValidGeoPoint(element)
        ) : [];
        const neighborhoodNodes = dataKind === 'features' ? json.elements.filter(element =>
          element && element.type === 'node' && element.tags && isValidGeoPoint(element) &&
          (element.tags.natural === 'tree' || element.tags.amenity === 'place_of_worship' ||
            element.tags.man_made === 'street_lamp' ||
            /^(traffic_signals|stop|give_way)$/.test(String(element.tags.highway || '')) ||
            Boolean(element.tags.traffic_sign))
        ) : [];
        const features = ways.slice();
        features.push(...neighborhoodNodes);
        for (const node of buildingNodes) {
          const isSchoolNode = /^(school|college|university|kindergarten)$/.test(node.tags.amenity || '');
          // Convert POI-only school and worship nodes into small closed footprints.
          const halfLat = (isSchoolNode ? 13 : 7) / 111320;
          const halfLon = (isSchoolNode ? 13 : 10) /
            (111320 * Math.max(0.2, Math.cos(node.lat * Math.PI / 180)));
          const tags = isSchoolNode ? node.tags : {
            ...node.tags,
            building: node.tags.building || (node.tags.religion === 'christian' ? 'church' : 'religious')
          };
          features.push({
            type: 'way',
            id: String(node.id) + (isSchoolNode ? '-school-point' : '-worship-point'),
            tags,
            sourceNode: node.id,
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
    this.stopStreaming();
    for (const chunk of this.streamChunks.values()) this.disposeStreamChunk(chunk, false);
    this.streamChunks.clear();
    this.streamSeenIds.clear();
    this.streamPending.clear();
    this.streamFailures.clear();
    this.supportGround = null;
    this.supportBody = null;
    this.roadSurfaceMesh = null;
    this.roadMarkingObjects = [];
    for (const body of this.staticBodies) this.physics.removeRigidBody(body);
    this.staticBodies = [];
    this.group.traverse(object => {
      if (object.geometry) object.geometry.dispose();
      if (object.material) {
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach(material => {
          if (material.map) material.map.dispose();
          if (material.bumpMap && material.bumpMap !== material.map) material.bumpMap.dispose();
          if (material.roughnessMap && material.roughnessMap !== material.map) material.roughnessMap.dispose();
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
      const groundTexture = createSurfaceTexture('grass');
      if (groundTexture) groundTexture.repeat.set(800, 800);
      const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(16000, 16000),
        new THREE.MeshStandardMaterial({ color: 0x698568, map: groundTexture, roughness: 1 })
      );
      ground.receiveShadow = true;
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -0.22;
      this.group.add(ground);

      const body = this.addFixedBody();
      this.physics.createCollider(
        this.RAPIER.ColliderDesc.cuboid(8000, 0.22, 8000).setTranslation(0, -0.25, 0).setFriction(1),
        body
      );
      this.supportGround = ground;
      this.supportBody = body;
      return;
    }

    const divisions = 32;
    const size = terrain.radius * 2;
    const positions = [];
    const colors = [];
    const indices = [];
    const uvs = [];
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
        uvs.push(x / 18, z / 18);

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
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const grassTexture = createSurfaceTexture('grass');
    const ground = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
      color: 0xffffff, map: grassTexture, vertexColors: true, roughness: 1, side: THREE.DoubleSide
    }));
    ground.receiveShadow = true;
    this.group.add(ground);

    // A matching trimesh collider lets the car drive over the sampled terrain.
    const body = this.addFixedBody();
    this.physics.createCollider(
      this.RAPIER.ColliderDesc.trimesh(new Float32Array(positions), new Uint32Array(indices)).setFriction(1),
      body
    );

    const supportTexture = createSurfaceTexture('grass');
    if (supportTexture) supportTexture.repeat.set(800, 800);
    const support = new THREE.Mesh(new THREE.PlaneGeometry(16000, 16000),
      new THREE.MeshStandardMaterial({ color: 0x637b5b, map: supportTexture, roughness: 1 }));
    support.rotation.x = -Math.PI / 2;
    support.position.y = -0.05;
    support.receiveShadow = true;
    this.group.add(support);
    const supportBody = this.addFixedBody();
    this.physics.createCollider(this.RAPIER.ColliderDesc.cuboid(8000, 0.22, 8000)
      .setTranslation(0, -0.27, 0).setFriction(1), supportBody);
    this.supportGround = support;
    this.supportBody = supportBody;
  }

  updateGroundSupport(x, z) {
    if (!this.supportGround || !this.supportBody || !Number.isFinite(x) || !Number.isFinite(z)) return;
    const dx = x - this.supportGround.position.x;
    const dz = z - this.supportGround.position.z;
    if (Math.hypot(dx, dz) < 8) return;
    this.supportGround.position.x = x;
    this.supportGround.position.z = z;
    const current = this.supportBody.translation();
    this.supportBody.setTranslation({ x, y: current.y, z }, true);
  }

  addRoads(ways) {
    if (!isValidGeoPoint(this.origin)) throw new Error('Road construction stopped because the city origin was missing or invalid.');
    const positions = [], colors = [], indices = [], uvs = [];
    const sidewalkPositions = [], sidewalkUvs = [], sidewalkIndices = [];
    const curbPositions = [], curbUvs = [], curbIndices = [];
    const asphaltTexture = createSurfaceTexture('asphalt');
    const concreteTexture = createSurfaceTexture('concrete');
    const whiteMarkings = [], yellowMarkings = [];
    const roadPatches = new Map();
    const colliderBody = this.addFixedBody();
    let vertex = 0, segmentTotal = 0;

    const addSurfaceQuad = (target, uvTarget, indexTarget, corners) => {
      const base = target.length / 3;
      for (const point of corners) {
        target.push(point.x, point.y, point.z);
        uvTarget.push(point.x / 4.5, point.z / 4.5);
      }
      indexTarget.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    const addDashes = (target, a, b, offset, dashLength, gapLength, y = 0.052) => {
      const dx = b.x - a.x, dz = b.z - a.z;
      const length = Math.hypot(dx, dz);
      if (length < 2) return;
      const ux = dx / length, uz = dz / length, nx = -uz, nz = ux;
      for (let distance = 2; distance < length - 1; distance += dashLength + gapLength) {
        const endDistance = Math.min(length - 0.5, distance + dashLength);
        target.push(
          a.x + ux * distance + nx * offset, y, a.z + uz * distance + nz * offset,
          a.x + ux * endDistance + nx * offset, y, a.z + uz * endDistance + nz * offset
        );
      }
    };

    this.roadSurfaceMesh = null;
    this.roadMarkingObjects = [];
    for (const way of ways) {
      if (segmentTotal >= 4200) break;
      const validGeometry = cleanGeoPoints(way?.geometry);
      if (validGeometry.length < 2) continue;
      const points = [];
      for (const point of validGeometry) {
        const local = localPoint(Number(point.lat), Number(point.lon), this.origin);
        const previous = points[points.length - 1];
        if (!previous || Math.hypot(local.x - previous.x, local.z - previous.z) > 0.65) points.push(local);
      }
      if (points.length < 2) continue;
      const roadTags = way.tags || {};
      const layout = roadLaneLayout(roadTags);
      const width = layout.width, highway = layout.highway;
      this.roadPaths.push({
        id: String(way.id ?? ('road-' + this.roadPaths.length)),
        points: points.map(point => ({ x: point.x, z: point.z })),
        width, highway, lit: String(roadTags.lit || '').toLowerCase(),
        maxspeed: String(roadTags.maxspeed || ''), oneway: String(roadTags.oneway || '').toLowerCase(),
        name: String(roadTags.name || '')
      });
      const roadColor = [0.23, 0.25, 0.26];
      const segmentLengths = points.slice(1).map((point, index) =>
        Math.hypot(point.x - points[index].x, point.z - points[index].z)
      );

      // Bounded miter joins replace independent rectangles at every bend.
      const joinedOffset = (pointIndex, distance) => {
        const point = points[pointIndex], normals = [];
        if (pointIndex > 0) {
          const length = segmentLengths[pointIndex - 1];
          if (length >= 0.65) {
            const previous = points[pointIndex - 1];
            normals.push({ x: -(point.z - previous.z) / length, z: (point.x - previous.x) / length });
          }
        }
        if (pointIndex < segmentLengths.length) {
          const length = segmentLengths[pointIndex];
          if (length >= 0.65) {
            const next = points[pointIndex + 1];
            normals.push({ x: -(next.z - point.z) / length, z: (next.x - point.x) / length });
          }
        }
        if (!normals.length) return { x: point.x, z: point.z };
        if (normals.length === 1) {
          return { x: point.x + normals[0].x * distance, z: point.z + normals[0].z * distance };
        }
        let mx = normals[0].x + normals[1].x, mz = normals[0].z + normals[1].z;
        const magnitude = Math.hypot(mx, mz);
        if (magnitude < 0.0001) { mx = normals[1].x; mz = normals[1].z; }
        else { mx /= magnitude; mz /= magnitude; }
        const denominator = Math.max(0.42, mx * normals[1].x + mz * normals[1].z);
        const miterScale = Math.min(2.4, 1 / denominator);
        return { x: point.x + mx * distance * miterScale, z: point.z + mz * distance * miterScale };
      };

      for (let i = 0; i < points.length - 1; i++) {
        const a = points[i], b = points[i + 1];
        const dx = b.x - a.x, dz = b.z - a.z, length = segmentLengths[i];
        if (length < 0.65) continue;
        const leftA = joinedOffset(i, width / 2), rightA = joinedOffset(i, -width / 2);
        const leftB = joinedOffset(i + 1, width / 2), rightB = joinedOffset(i + 1, -width / 2);
        positions.push(
          leftA.x, 0.018, leftA.z, rightA.x, 0.018, rightA.z,
          rightB.x, 0.018, rightB.z, leftB.x, 0.018, leftB.z
        );
        // World-space UVs make intersecting roads share the same asphalt texture phase.
        uvs.push(
          leftA.x / 5, leftA.z / 5, rightA.x / 5, rightA.z / 5,
          rightB.x / 5, rightB.z / 5, leftB.x / 5, leftB.z / 5
        );
        for (let k = 0; k < 4; k++) colors.push(...roadColor);
        indices.push(vertex, vertex + 2, vertex + 1, vertex, vertex + 3, vertex + 2);
        vertex += 4;

        const yaw = Math.atan2(dx, dz);
        const rotation = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
        const collider = this.RAPIER.ColliderDesc.cuboid(width / 2, 0.025, length / 2 + 0.18)
          .setTranslation((a.x + b.x) / 2, -0.007, (a.z + b.z) / 2)
          .setRotation(rotation).setFriction(1.15).setRestitution(0.02);
        this.physics.createCollider(collider, colliderBody);
        this.roadSegments.push({ a, b, width });
        segmentTotal++;

        const sidewalkMode = String(way.tags?.sidewalk || 'both').toLowerCase();
        const canAddSidewalk = !/^(motorway|motorway_link|trunk|trunk_link|track)$/.test(highway) &&
          !/^(no|none)$/.test(sidewalkMode) && width < 20;
        if (canAddSidewalk) {
          const sideList = sidewalkMode === 'left' ? [1] : sidewalkMode === 'right' ? [-1] : [-1, 1];
          for (const side of sideList) {
            const at = (pointIndex, offset, y) => {
              const joined = joinedOffset(pointIndex, offset * side);
              return { x: joined.x, y, z: joined.z };
            };
            const curbInner = width / 2 + 0.015, curbOuter = width / 2 + 0.17;
            const walkOuter = width / 2 + 1.95;
            addSurfaceQuad(curbPositions, curbUvs, curbIndices, [
              at(i, curbInner, 0.105), at(i, curbOuter, 0.105),
              at(i + 1, curbOuter, 0.105), at(i + 1, curbInner, 0.105)
            ]);
            addSurfaceQuad(sidewalkPositions, sidewalkUvs, sidewalkIndices, [
              at(i, curbOuter, 0.058), at(i, walkOuter, 0.058),
              at(i + 1, walkOuter, 0.058), at(i + 1, curbOuter, 0.058)
            ]);
          }
        }

        const laneWidth = layout.laneWidth;
        const dividerEligible = !layout.oneWay && layout.lanes >= 2 &&
          /^(motorway|trunk|primary|secondary|tertiary|unclassified)$/.test(highway);
        const centerOffset = -width / 2 + layout.backwardLanes * laneWidth;
        if (dividerEligible) addDashes(yellowMarkings, a, b, centerOffset, 4.6, 5.4, 0.056);
        if (layout.oneWay) {
          for (let lane = 1; lane < layout.lanes; lane++) {
            addDashes(whiteMarkings, a, b, -width / 2 + lane * laneWidth, 4.0, 4.0, 0.058);
          }
        } else {
          for (let lane = 1; lane < layout.backwardLanes; lane++) {
            addDashes(whiteMarkings, a, b, -width / 2 + lane * laneWidth, 4.0, 4.5, 0.058);
          }
          for (let lane = 1; lane < layout.forwardLanes; lane++) {
            addDashes(whiteMarkings, a, b, centerOffset + lane * laneWidth, 4.0, 4.5, 0.058);
          }
        }
        if (layout.major && width >= 9.5) {
          const edge = width / 2 - 0.28;
          const edgeA1 = joinedOffset(i, edge), edgeB1 = joinedOffset(i + 1, edge);
          const edgeA2 = joinedOffset(i, -edge), edgeB2 = joinedOffset(i + 1, -edge);
          whiteMarkings.push(
            edgeA1.x, 0.06, edgeA1.z, edgeB1.x, 0.06, edgeB1.z,
            edgeA2.x, 0.06, edgeA2.z, edgeB2.x, 0.06, edgeB2.z
          );
        }
      }

      // Small asphalt fans close the seams at sharper mapped bends.
      for (let p = 1; p < points.length - 1; p++) {
        const a = points[p - 1], b = points[p], c = points[p + 1];
        const ix = b.x - a.x, iz = b.z - a.z, ox = c.x - b.x, oz = c.z - b.z;
        const il = Math.hypot(ix, iz), ol = Math.hypot(ox, oz);
        if (il < 0.65 || ol < 0.65) continue;
        const dot = (ix * ox + iz * oz) / (il * ol);
        if (dot >= 0.94 || dot <= -0.95) continue;
        const key = Math.round(b.x * 2) + ':' + Math.round(b.z * 2);
        const radius = width / 2 + 0.12;
        const prior = roadPatches.get(key);
        if (!prior) roadPatches.set(key, { x: b.x, z: b.z, radius });
        else prior.radius = Math.max(prior.radius, radius);
      }
    }

    for (const patch of roadPatches.values()) {
      const sides = 16, base = positions.length / 3;
      positions.push(patch.x, 0.0205, patch.z);
      uvs.push(patch.x / 5, patch.z / 5);
      colors.push(0.23, 0.25, 0.26);
      for (let side = 0; side <= sides; side++) {
        const angle = side / sides * Math.PI * 2;
        const x = patch.x + Math.cos(angle) * patch.radius;
        const z = patch.z + Math.sin(angle) * patch.radius;
        positions.push(x, 0.0205, z);
        uvs.push(x / 5, z / 5);
        colors.push(0.23, 0.25, 0.26);
      }
      for (let side = 0; side < sides; side++) indices.push(base, base + side + 1, base + side + 2);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const roadMesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
      color: 0xffffff, map: asphaltTexture, bumpMap: asphaltTexture, bumpScale: 0.018,
      vertexColors: true, roughness: 0.98, side: THREE.DoubleSide
    }));
    roadMesh.receiveShadow = true;
    this.roadSurfaceMesh = roadMesh;
    this.group.add(roadMesh);

    if (curbPositions.length) {
      const curbGeometry = new THREE.BufferGeometry();
      curbGeometry.setAttribute('position', new THREE.Float32BufferAttribute(curbPositions, 3));
      curbGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(curbUvs, 2));
      curbGeometry.setIndex(curbIndices);
      curbGeometry.computeVertexNormals();
      const curbMesh = new THREE.Mesh(curbGeometry, new THREE.MeshStandardMaterial({
        color: 0xd3d1c8, map: concreteTexture, roughness: 0.94, side: THREE.DoubleSide
      }));
      curbMesh.receiveShadow = true;
      this.group.add(curbMesh);
    }
    if (sidewalkPositions.length) {
      const sidewalkGeometry = new THREE.BufferGeometry();
      sidewalkGeometry.setAttribute('position', new THREE.Float32BufferAttribute(sidewalkPositions, 3));
      sidewalkGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(sidewalkUvs, 2));
      sidewalkGeometry.setIndex(sidewalkIndices);
      sidewalkGeometry.computeVertexNormals();
      const sidewalkMesh = new THREE.Mesh(sidewalkGeometry, new THREE.MeshStandardMaterial({
        color: 0xdeddd6, map: concreteTexture, roughness: 0.96, side: THREE.DoubleSide
      }));
      sidewalkMesh.receiveShadow = true;
      this.group.add(sidewalkMesh);
    }
    if (whiteMarkings.length) {
      const markingGeometry = new THREE.BufferGeometry();
      markingGeometry.setAttribute('position', new THREE.Float32BufferAttribute(whiteMarkings, 3));
      const markings = new THREE.LineSegments(markingGeometry,
        new THREE.LineBasicMaterial({ color: 0xe5e4dc, transparent: true, opacity: 0.92 }));
      this.roadMarkingObjects.push(markings);
      this.group.add(markings);
    }
    if (yellowMarkings.length) {
      const centerGeometry = new THREE.BufferGeometry();
      centerGeometry.setAttribute('position', new THREE.Float32BufferAttribute(yellowMarkings, 3));
      const markings = new THREE.LineSegments(centerGeometry,
        new THREE.LineBasicMaterial({ color: 0xe5bd43, transparent: true, opacity: 0.96 }));
      this.roadMarkingObjects.push(markings);
      this.group.add(markings);
    }
  }

  addRoadOverlay() {
    if (this.roadSurfaceMesh && this.roadSurfaceMesh.geometry &&
      this.roadSurfaceMesh.geometry.getAttribute('position')?.count) {
      const material = this.roadSurfaceMesh.material.clone();
      // Water renders transparently without writing depth. This final road pass is drawn
      // afterward, while normal depth testing still keeps roads behind cars/buildings.
      material.transparent = true;
      material.opacity = 1;
      material.depthTest = true;
      material.depthWrite = true;
      const overlay = new THREE.Mesh(this.roadSurfaceMesh.geometry, material);
      overlay.renderOrder = 1000;
      overlay.receiveShadow = true;
      this.group.add(overlay);
    }
    for (const source of this.roadMarkingObjects || []) {
      if (!source.geometry || !source.geometry.getAttribute('position')?.count) continue;
      const material = source.material.clone();
      material.transparent = true;
      material.depthTest = true;
      material.depthWrite = false;
      const overlay = new THREE.LineSegments(source.geometry, material);
      overlay.renderOrder = 1001;
      this.group.add(overlay);
    }
  }


  addRoadFurniture(roadPaths, features, terrain = null) {
    const poleG=new THREE.CylinderGeometry(.055,.08,5.6,6), poleM=new THREE.MeshStandardMaterial({color:0x4b5359,metalness:.65,roughness:.48});
    const armG=new THREE.BoxGeometry(.82,.10,.13), armM=new THREE.MeshStandardMaterial({color:0x3e454a,metalness:.55,roughness:.5});
    const bulbG=new THREE.SphereGeometry(.13,7,5), bulbM=new THREE.MeshStandardMaterial({color:0xffe5ac,emissive:0xffc86b,emissiveIntensity:.7});
    const poles=[],arms=[],bulbs=[];
    const sampleAt=(pts,d)=>{let run=0;for(let i=0;i<pts.length-1;i++){const a=pts[i],b=pts[i+1],dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz);if(run+len>=d&&len>.01){const t=(d-run)/len;return{x:a.x+dx*t,z:a.z+dz*t,dx:dx/len,dz:dz/len};}run+=len;}return null;};
    const addLamp=(x,z,inX,inZ)=>{const y=groundHeightAt(terrain,this.roadSegments,x,z),q=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1,0,0),new THREE.Vector3(inX,0,inZ).normalize());poles.push(new THREE.Matrix4().compose(new THREE.Vector3(x,y+2.8,z),new THREE.Quaternion(),new THREE.Vector3(1,1,1)));arms.push(new THREE.Matrix4().compose(new THREE.Vector3(x+inX*.38,y+5.35,z+inZ*.38),q,new THREE.Vector3(1,1,1)));bulbs.push(new THREE.Matrix4().compose(new THREE.Vector3(x+inX*.76,y+5.28,z+inZ*.76),new THREE.Quaternion(),new THREE.Vector3(1,1,1)));};
    let lampTotal=0;
    for(const path of roadPaths||[]){
      if(lampTotal>=180||path.lit==='no'||!/^(residential|living_street|tertiary|secondary|primary|unclassified|service)$/.test(path.highway))continue;
      const pts=path.points||[];let total=0;for(let i=1;i<pts.length;i++)total+=Math.hypot(pts[i].x-pts[i-1].x,pts[i].z-pts[i-1].z);
      if(total<48)continue;const step=/^(primary|secondary)$/.test(path.highway)?90:64;let index=0;
      for(let d=step*.5;d<total-8&&lampTotal<180;d+=step){const p=sampleAt(pts,d);if(!p)continue;const side=(index+++(Math.abs(Number.parseInt(path.id,10)||0)%2))%2?1:-1,nx=-p.dz,nz=p.dx,offset=path.width/2+2.7,x=p.x+nx*offset*side,z=p.z+nz*offset*side;if(distanceToRoadEdge(x,z,this.roadSegments)<1)continue;addLamp(x,z,-nx*side,-nz*side);lampTotal++;}
      const speed=String(path.maxspeed||'').match(/\d{1,3}/);if(speed&&pts.length>1){const p=sampleAt(pts,Math.min(18,total*.4));if(p)this.addRoadSign(p.x-p.dz*(path.width/2+3.8),p.z+p.dx*(path.width/2+3.8),speed[0],p.dx,p.dz,terrain);}
    }
    for(const f of features||[]){if(f?.type!=='node'||!isValidGeoPoint(f)||f.tags?.man_made!=='street_lamp')continue;const p=localPoint(Number(f.lat),Number(f.lon),this.origin);if(lampTotal<210&&distanceToRoadEdge(p.x,p.z,this.roadSegments)>.4){addLamp(p.x,p.z,0,1);lampTotal++;}}
    if(poles.length){const pm=new THREE.InstancedMesh(poleG,poleM,poles.length),am=new THREE.InstancedMesh(armG,armM,arms.length),bm=new THREE.InstancedMesh(bulbG,bulbM,bulbs.length);poles.forEach((m,i)=>pm.setMatrixAt(i,m));arms.forEach((m,i)=>am.setMatrixAt(i,m));bulbs.forEach((m,i)=>bm.setMatrixAt(i,m));pm.instanceMatrix.needsUpdate=am.instanceMatrix.needsUpdate=bm.instanceMatrix.needsUpdate=true;for(const mesh of [pm,am,bm]){mesh.castShadow=false;mesh.receiveShadow=false;mesh.userData.noWorldShadow=true;}this.group.add(pm,am,bm);}
    for(const f of features||[]){
      if(f?.type!=='node'||!isValidGeoPoint(f))continue;const tags=f.tags||{},control=String(tags.highway||tags.traffic_sign||'').toLowerCase();
      const stop=control==='stop'||control.includes('stop'),give=control==='give_way'||control==='yield'||control.includes('give_way'),signal=control==='traffic_signals';
      if(!stop&&!give&&!signal)continue;const p=localPoint(Number(f.lat),Number(f.lon),this.origin),y=groundHeightAt(terrain,this.roadSegments,p.x,p.z),x=p.x+4.2,z=p.z;
      const post=new THREE.Mesh(new THREE.CylinderGeometry(.045,.065,2.7,6),poleM.clone());post.position.set(x,y+1.35,z);this.group.add(post);
      if(signal){const housing=new THREE.Mesh(new THREE.BoxGeometry(.36,1.12,.25),new THREE.MeshStandardMaterial({color:0x252a2e}));housing.position.set(x,y+2.65,z);this.group.add(housing);[0xd84237,0xe2b244,0x4b9c60].forEach((color,i)=>{const lens=new THREE.Mesh(new THREE.SphereGeometry(.105,8,6),new THREE.MeshStandardMaterial({color,emissive:color,emissiveIntensity:.2}));lens.position.set(x,y+2.95-i*.32,z+.14);this.group.add(lens);});}
      else{const canvas=document.createElement('canvas');canvas.width=canvas.height=128;const c=canvas.getContext('2d');if(!c)continue;if(stop){c.fillStyle='#c9272d';c.strokeStyle='#fff';c.lineWidth=8;c.beginPath();for(let i=0;i<8;i++){const a=Math.PI/8+i*Math.PI/4,px=64+Math.cos(a)*55,py=64+Math.sin(a)*55;if(!i)c.moveTo(px,py);else c.lineTo(px,py);}c.closePath();c.fill();c.stroke();c.fillStyle='#fff';c.font='bold 26px Arial';c.textAlign='center';c.textBaseline='middle';c.fillText('STOP',64,66);}else{c.fillStyle='#fff';c.strokeStyle='#d52f34';c.lineWidth=9;c.beginPath();c.moveTo(64,116);c.lineTo(8,18);c.lineTo(120,18);c.closePath();c.fill();c.stroke();c.fillStyle='#333';c.font='bold 18px Arial';c.textAlign='center';c.textBaseline='middle';c.fillText('YIELD',64,58);}const plate=new THREE.Mesh(new THREE.PlaneGeometry(.88,.88),new THREE.MeshStandardMaterial({map:new THREE.CanvasTexture(canvas),transparent:true,side:THREE.DoubleSide}));plate.position.set(x,y+2.45,z);this.group.add(plate);}
    }
  }

  addRoadSign(x,z,value,tangentX=1,tangentZ=0,terrain=null) {
    const y=groundHeightAt(terrain,this.roadSegments,x,z);
    const pole=new THREE.Mesh(new THREE.CylinderGeometry(.035,.05,2.25,6),
      new THREE.MeshStandardMaterial({color:0x777c80,metalness:.6,roughness:.5}));
    pole.position.set(x,y+1.12,z);
    this.group.add(pole);
    // US-style rectangular speed-limit plate.
    const canvas=document.createElement('canvas');
    canvas.width=128;canvas.height=160;
    const c=canvas.getContext('2d');
    if(!c)return;
    c.fillStyle='#fff';c.strokeStyle='#17191b';c.lineWidth=6;
    c.beginPath();c.roundRect(8,5,112,150,5);c.fill();c.stroke();
    c.fillStyle='#111';c.textAlign='center';c.textBaseline='middle';
    c.font='bold 16px Arial';c.fillText('SPEED',64,28);c.fillText('LIMIT',64,47);
    c.font='bold 52px Arial';c.fillText(String(value),64,102);
    const plate=new THREE.Mesh(new THREE.PlaneGeometry(.86,1.08),
      new THREE.MeshStandardMaterial({map:new THREE.CanvasTexture(canvas),side:THREE.DoubleSide}));
    plate.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),
      new THREE.Vector3(-tangentZ,0,tangentX).normalize());
    plate.position.set(x,y+2.17,z);
    this.group.add(plate);
  }
  addBuildings(ways) {
    if (!isValidGeoPoint(this.origin)) throw new Error('Building construction stopped because the city origin was missing or invalid.');
    const colliderBody = this.addFixedBody();
    const facadeTexture = createSurfaceTexture('facade');
    const roofTexture = createSurfaceTexture('roof');
    const officeMaterials = [0xc5c1b7, 0xb7c2c8, 0xc9b79e, 0x969f9c, 0xd0cfc7, 0xaab3bd]
      .map(color => new THREE.MeshStandardMaterial({ color, map: facadeTexture, roughness: 0.9 }));
    const homeMaterials = [0xd8d0bd, 0xc9c2b4, 0xd1c5a8, 0xb8c7be, 0xc4ced0, 0xe0d7c8]
      .map(color => new THREE.MeshStandardMaterial({ color, map: facadeTexture, roughness: 0.94 }));
    const outbuildingMaterials = [0x89775c, 0x736b5a, 0x9a8a70, 0x827f73]
      .map(color => new THREE.MeshStandardMaterial({ color, map: facadeTexture, roughness: 0.98 }));
    const roofMaterials = [0x494b50, 0x5b3f38, 0x6b5142, 0x393d43, 0x765044, 0x55575a]
      .map(color => new THREE.MeshStandardMaterial({ color, map: roofTexture, roughness: 0.96, side: THREE.DoubleSide }));
    const windowPositions = [], windowIndices = [];
    const doorPositions = [], doorIndices = [];
    const buildingColliderPositions = [], buildingColliderIndices = [];
    let mappedCampusBuildingCount = 0;
    const windowMaterial = new THREE.MeshStandardMaterial({
      color: 0x263d50, metalness: 0.18, roughness: 0.3,
      emissive: 0x111d27, emissiveIntensity: 0.12, side: THREE.DoubleSide
    });
    const doorMaterial = new THREE.MeshStandardMaterial({
      color: 0x594333, roughness: 0.92, side: THREE.DoubleSide
    });
    const churchMaterial = new THREE.MeshStandardMaterial({ color: 0xd7d0bd, map: facadeTexture, roughness: 0.95 });
    const crossMaterial = new THREE.MeshStandardMaterial({ color: 0xe4ddca, roughness: 0.85 });
    let built = 0;

    const campusAreas = [];
    for (const feature of ways) {
      const tags = feature?.tags || {};
      const isCampusOutline =
        /^(school|college|university|kindergarten)$/.test(tags.amenity || '') ||
        tags.landuse === 'education' || tags.education === 'school';
      if (!isCampusOutline || tags.building || tags['building:part']) continue;
      const outline = cleanGeoPoints(feature.geometry);
      if (outline.length < 4) continue;
      const polygon = outline.map(point => localPoint(Number(point.lat), Number(point.lon), this.origin));
      if (polygon.length > 2) campusAreas.push(polygon.slice(0, -1));
    }
    const centerForFeature = feature => {
      const points = cleanGeoPoints(feature?.geometry);
      if (!points.length) return null;
      let x = 0, z = 0, count = 0;
      for (const point of points) {
        const local = localPoint(Number(point.lat), Number(point.lon), this.origin);
        x += local.x; z += local.z; count++;
      }
      return count ? { x: x / count, z: z / count } : null;
    };
    const campusMembership = new Map();
    const isInsideSchoolGrounds = feature => {
      if (campusMembership.has(feature)) return campusMembership.get(feature);
      const center = centerForFeature(feature);
      const inside = Boolean(center && campusAreas.some(polygon => pointInPolygon(center.x, center.z, polygon)));
      campusMembership.set(feature, inside);
      return inside;
    };
    const orderedWays = ways.slice().sort((left, right) => {
      const priority = feature => {
        const tags = feature?.tags || {};
        const building = String(tags.building || '').toLowerCase();
        const educational = /^(school|college|university|kindergarten)$/.test(tags.amenity || '') ||
          /^(school|college|university|kindergarten)$/.test(building) ||
          tags.landuse === 'education' || tags.education === 'school';
        return educational ? 150 : isInsideSchoolGrounds(feature) ? 110 :
          tags['building:part'] ? 35 : 0;
      };
      return priority(right) - priority(left);
    });
    for (const way of orderedWays) {
      if (built >= 1000 || !Array.isArray(way.geometry) || way.geometry.length < 4) continue;
      const valid = cleanGeoPoints(way.geometry);
      if (valid.length < 4) continue;
      const points = valid.map(p => localPoint(Number(p.lat), Number(p.lon), this.origin));
      const cleaned = [];
      for (const point of points) {
        const previous = cleaned[cleaned.length - 1];
        if (!previous || Math.hypot(point.x - previous.x, point.z - previous.z) > 0.65) cleaned.push(point);
      }
      if (cleaned.length < 4 || Math.hypot(cleaned[0].x - cleaned[cleaned.length - 1].x,
        cleaned[0].z - cleaned[cleaned.length - 1].z) > 1.5) continue;
      const footprintMetrics = analyzeFootprint(cleaned.slice(0, -1));
      if (!footprintMetrics) continue;
      const xs = cleaned.map(p => p.x), zs = cleaned.map(p => p.z);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
      const width = maxX - minX, depth = maxZ - minZ;
      const tags = way.tags || {};
      const buildingType = String(tags.building || tags['building:part'] || '').toLowerCase();
      const buildingCenter = {
        x: footprintMetrics.points.reduce((sum, point) => sum + point.x, 0) / footprintMetrics.points.length,
        z: footprintMetrics.points.reduce((sum, point) => sum + point.z, 0) / footprintMetrics.points.length
      };
      const onSchoolCampus = campusAreas.some(polygon =>
        pointInPolygon(buildingCenter.x, buildingCenter.z, polygon)
      );
      const mappedHeight = onSchoolCampus && !tags.height && !tags['building:levels']
        ? Math.max(8.5, buildingHeight(tags, way.id))
        : buildingHeight(tags, way.id);
      const levelTag = parseFloat(tags['building:levels'] || '');
      const explicitUse = String(tags['building:use'] || tags.use || '').toLowerCase();
      const clearlyNonResidential = Boolean(tags.shop || tags.office || tags.amenity || tags.industrial ||
        tags.commercial || tags.healthcare || tags.tourism || tags.leisure ||
        (explicitUse && explicitUse !== 'residential' && explicitUse !== 'shed'));
      const isShed = isShedBuilding(tags);
      const isGarage = isGarageBuilding(tags);
      const canInferHouse = (buildingType === 'yes' || !buildingType) &&
        !clearlyNonResidential && !isShed && !isGarage &&
        footprintMetrics.longSpan >= 6 && footprintMetrics.longSpan <= 34 &&
        footprintMetrics.shortSpan >= 3.8 && footprintMetrics.shortSpan <= 22 &&
        footprintMetrics.area >= 30 && footprintMetrics.area <= 620 &&
        footprintMetrics.rectangularity >= 0.56 &&
        (!Number.isFinite(levelTag) || levelTag <= 3.5) && mappedHeight <= 10.5;
      const inferredResidential = canInferHouse;
      const isResidential = !isShed && !isGarage && (isResidentialBuilding(tags) || inferredResidential);
      const isSmallOutbuilding = isShed || isGarage;
      const isChurch = isChurchBuilding(tags);
      const isCampus =
        /^(school|college|university|kindergarten)$/.test(tags.amenity || '') ||
        /^(school|college|university|kindergarten)$/.test(buildingType) ||
        tags.landuse === 'education' || tags.education === 'school' || onSchoolCampus;
      const isCampusOutline =
        /^(school|college|university|kindergarten)$/.test(tags.amenity || '') ||
        tags.landuse === 'education' || tags.education === 'school';
      const isBuildingPart = Boolean(tags['building:part']) || buildingType === 'part';
      const majorPublicBuilding = /^(hospital|public|civic|university|college|school|kindergarten)$/.test(buildingType) ||
        /^(hospital|school|college|university)$/.test(tags.amenity || '');
      const maxDimension = isCampus ? 950 : isBuildingPart ? 650 :
        majorPublicBuilding ? 520 : 240;
      const footprintDimension = Math.max(footprintMetrics.longSpan, footprintMetrics.shortSpan);
      if (tags.amenity === 'place_of_worship' && !tags.building && !tags['building:part'] &&
        (width > 45 || depth > 45)) continue;
      if (footprintDimension < 2 || footprintDimension > maxDimension) continue;
      const isPrimaryCampusBuilding = onSchoolCampus && Boolean(tags.building) &&
        !tags['building:part'] && !isShed && !isGarage &&
        footprintDimension >= 12 && footprintMetrics.area >= 120;

      const shape = new THREE.Shape();
      shape.moveTo(cleaned[0].x, -cleaned[0].z);
      for (let i = 1; i < cleaned.length; i++) shape.lineTo(cleaned[i].x, -cleaned[i].z);
      shape.closePath();

      if (isCampusOutline && !tags.building && !tags['building:part']) {
        const campusGeometry = new THREE.ShapeGeometry(shape);
        campusGeometry.rotateX(-Math.PI / 2);
        this.group.add(new THREE.Mesh(campusGeometry,
          new THREE.MeshStandardMaterial({ color: 0x587b4c, roughness: 1, side: THREE.DoubleSide })));
        if (tags.name && typeof document !== 'undefined') {
          const canvas = document.createElement('canvas');
          canvas.width = 512; canvas.height = 128;
          const context = canvas.getContext('2d');
          if (context) {
            context.fillStyle = 'rgba(15, 28, 20, 0.82)';
            context.beginPath(); context.roundRect(8, 8, 496, 112, 18); context.fill();
            context.font = 'bold 42px system-ui, sans-serif';
            context.textAlign = 'center'; context.textBaseline = 'middle'; context.fillStyle = '#f3f8ee';
            context.fillText(String(tags.name).slice(0, 28), 256, 64, 460);
            const texture = new THREE.CanvasTexture(canvas);
            const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
            sprite.position.set((minX + maxX) / 2, 0.35, (minZ + maxZ) / 2);
            sprite.scale.set(Math.min(44, Math.max(18, width * 0.55)), Math.min(11, Math.max(4, depth * 0.14)), 1);
            this.group.add(sprite);
          }
        }
        built++;
        this.schoolCount++;
        continue;
      }

      const seed = Math.abs(Number.parseInt(String(way.id), 10) || built);
      const heightText = String(tags.height || '').trim();
      const rawTaggedHeight = parseFloat(heightText.replace(/[^0-9.]/g, ''));
      const explicitHeight = /(?:ft|feet|')/i.test(heightText) ? rawTaggedHeight * 0.3048 : rawTaggedHeight;
      const inferredFloors = Number.isFinite(explicitHeight) && explicitHeight >= 6.2
        ? Math.max(2, Math.min(3, Math.round((explicitHeight - 1.2) / 3.0))) : 1;
      const floors = isResidential
        ? Math.max(1, Math.min(3, Number.isFinite(levelTag) && levelTag > 0 ? Math.round(levelTag) : inferredFloors))
        : Number.isFinite(levelTag) && levelTag > 0 ? Math.max(1, Math.min(3, Math.round(levelTag))) : 1;
      const wallHeight = isShed ? 2.25 : isGarage ? 2.45
        : isResidential ? (floors === 1 ? 3.15 : 2.85 * floors + 0.2)
        : isChurch ? Math.max(7.2, mappedHeight - 2.7) : mappedHeight;
      const roofRise = isShed ? 0.48 : isGarage ? 0.38
        : isResidential ? 1.3 + (floors > 1 ? 0.18 : 0) : isChurch ? 2.65 : 0;
      const totalHeight = wallHeight + roofRise;
      const baseY = parseMetricLength(tags.min_height || tags['building:min_height'] || tags.render_min_height) || 0;
      let geometry;
      try {
        geometry = new THREE.ExtrudeGeometry(shape, { depth: wallHeight, bevelEnabled: false, curveSegments: 1 });
        geometry.rotateX(-Math.PI / 2);
        if (baseY > 0) geometry.translate(0, baseY, 0);
        applyFacadeUVs(geometry);
      } catch (error) {
        console.warn('Skipping malformed building footprint:', error);
        continue;
      }

      const wallColor = tags['building:colour'] || tags['building:color'] || tags.colour;
      const roofColor = tags['roof:colour'] || tags['roof:color'];
      let wallMaterial = isChurch ? churchMaterial
        : isSmallOutbuilding ? outbuildingMaterials[seed % outbuildingMaterials.length]
        : isResidential ? homeMaterials[seed % homeMaterials.length] : officeMaterials[seed % officeMaterials.length];
      if (wallColor) {
        try { wallMaterial = new THREE.MeshStandardMaterial({ color: wallColor, map: facadeTexture, roughness: 0.9 }); }
        catch (error) { console.warn('Ignoring unsupported building colour:', wallColor); }
      }
      const wallMesh = new THREE.Mesh(geometry, wallMaterial);
      wallMesh.castShadow = true;
      wallMesh.receiveShadow = true;
      this.group.add(wallMesh);
      if (isPrimaryCampusBuilding) mappedCampusBuildingCount++;

      const buildingPositions = geometry.getAttribute('position');
      const baseVertex = buildingColliderPositions.length / 3;
      for (let vertex = 0; vertex < buildingPositions.count; vertex++) {
        buildingColliderPositions.push(
          buildingPositions.getX(vertex),
          buildingPositions.getY(vertex),
          buildingPositions.getZ(vertex)
        );
      }
      if (geometry.index) {
        const geometryIndices = geometry.index.array;
        for (let index = 0; index < geometryIndices.length; index++) {
          buildingColliderIndices.push(baseVertex + geometryIndices[index]);
        }
      } else {
        for (let vertex = 0; vertex < buildingPositions.count; vertex++) {
          buildingColliderIndices.push(baseVertex + vertex);
        }
      }

      if (isResidential || isChurch || isSmallOutbuilding) {
        let roofMaterial = roofMaterials[seed % roofMaterials.length];
        if (roofColor) {
          try { roofMaterial = new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.96, side: THREE.DoubleSide }); }
          catch (error) { console.warn('Ignoring unsupported roof colour:', roofColor); }
        }
        const roofGeometries = makePitchedRoofGeometries(
          footprintMetrics.points, baseY + wallHeight, roofRise, tags['roof:shape']
        );
        for (const roofGeometry of roofGeometries) {
          applyFacadeUVs(roofGeometry);
          const roofMesh = new THREE.Mesh(roofGeometry, roofMaterial);
          roofMesh.castShadow = true;
          roofMesh.receiveShadow = true;
          this.group.add(roofMesh);
        }
      } else if (roofColor) {
        try {
          const roofGeometry = new THREE.ShapeGeometry(shape);
          roofGeometry.rotateX(-Math.PI / 2);
          applyPlanarUVs(roofGeometry, 7);
          const roof = new THREE.Mesh(roofGeometry, new THREE.MeshStandardMaterial({ color: roofColor, map: roofTexture, roughness: 0.96, side: THREE.DoubleSide }));
          roof.castShadow = true;
          roof.receiveShadow = true;
          roof.position.y = baseY + totalHeight + 0.025;
          this.group.add(roof);
        } catch (error) {
          console.warn('Ignoring unsupported roof colour:', roofColor);
        }
      }

      if (isChurch) {
        const towerX = minX + width * 0.22, towerZ = minZ + depth * 0.22;
        const tower = new THREE.Mesh(new THREE.BoxGeometry(3.0, 4.4, 3.0), churchMaterial);
        tower.position.set(towerX, baseY + wallHeight + 1.85, towerZ);
        tower.castShadow = true;
        const spire = new THREE.Mesh(new THREE.ConeGeometry(2.15, 3.8, 4), roofMaterials[(seed + 1) % roofMaterials.length]);
        spire.position.set(towerX, baseY + wallHeight + 5.8, towerZ);
        spire.castShadow = true;
        this.group.add(tower, spire);
        const ChristianBuilding = tags.religion === 'christian' ||
          /^(church|chapel|cathedral)$/.test(String(tags.building || '').toLowerCase());
        if (ChristianBuilding) {
          const vertical = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.7, 0.22), crossMaterial);
          vertical.position.set(towerX, baseY + wallHeight + 8.2, towerZ);
          const horizontal = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.2, 0.22), crossMaterial);
          horizontal.position.set(towerX, baseY + wallHeight + 8.25, towerZ);
          this.group.add(vertical, horizontal);
        }
        this.churchCount++;
      }

      const footprint = cleaned.slice(0, -1);
      this.buildingFootprints.push(footprint);
      if (isResidential) this.residentialYards.push({
        points: footprint, minX, maxX, minZ, maxZ,
        centerX: (minX + maxX) / 2, centerZ: (minZ + maxZ) / 2, id: way.id
      });

      let area = 0;
      for (let i = 0; i < cleaned.length - 1; i++) area += cleaned[i].x * cleaned[i + 1].z - cleaned[i + 1].x * cleaned[i].z;
      const outwardSign = area >= 0 ? 1 : -1;
      const windowRows = isResidential ? Math.min(2, floors)
        : isSmallOutbuilding ? 0
        : Math.max(1, Math.min(24, Number.isFinite(levelTag) && levelTag > 0 ? Math.round(levelTag) : Math.floor(wallHeight / 3.2)));
      let addedResidentialDoor = false;
      for (let i = 0; i < cleaned.length - 1; i++) {
        const a = cleaned[i], b = cleaned[i + 1];
        const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
        if (length < 5 || isChurch || isSmallOutbuilding) continue;
        const ux = dx / length, uz = dz / length;
        const nx = dz / length * outwardSign, nz = -dx / length * outwardSign;

        // One simple entrance makes a detached house read less like a repeated office facade.
        if (isResidential && !addedResidentialDoor) {
          const doorWidth = Math.min(0.98, length * 0.22);
          const doorHeight = Math.min(2.15, wallHeight - 0.3);
          const cx = (a.x + b.x) / 2 + nx * 0.055;
          const cz = (a.z + b.z) / 2 + nz * 0.055;
          const leftX = cx - ux * doorWidth / 2, leftZ = cz - uz * doorWidth / 2;
          const rightX = cx + ux * doorWidth / 2, rightZ = cz + uz * doorWidth / 2;
          const doorVertex = doorPositions.length / 3;
          doorPositions.push(
            leftX, baseY + 0.06, leftZ, rightX, baseY + 0.06, rightZ,
            rightX, baseY + doorHeight, rightZ, leftX, baseY + doorHeight, leftZ
          );
          doorIndices.push(doorVertex, doorVertex + 1, doorVertex + 2,
            doorVertex, doorVertex + 2, doorVertex + 3);
          addedResidentialDoor = true;
        }

        const spacing = isResidential ? 6.6 : 2.65;
        const columns = Math.min(24, Math.max(1, Math.floor(length / spacing)));
        const windowWidth = Math.min(isResidential ? 1.2 : 1.15, (length / (columns + 1)) * (isResidential ? 0.48 : 0.55));
        for (let row = 0; row < windowRows; row++) {
          const y = baseY + 0.95 + row * 3.05, windowHeight = isResidential ? 0.88 : 1.15;
          if (y + windowHeight > wallHeight - 0.25) break;
          for (let column = 0; column < columns; column++) {
            if (windowPositions.length / 12 >= 24000) break;
            const t = (column + 1) / (columns + 1);
            const cx = a.x + dx * t + nx * 0.035, cz = a.z + dz * t + nz * 0.035;
            const leftX = cx - ux * windowWidth / 2, leftZ = cz - uz * windowWidth / 2;
            const rightX = cx + ux * windowWidth / 2, rightZ = cz + uz * windowWidth / 2;
            const vertex = windowPositions.length / 3;
            windowPositions.push(leftX, y, leftZ, rightX, y, rightZ, rightX, y + windowHeight, rightZ, leftX, y + windowHeight, leftZ);
            windowIndices.push(vertex, vertex + 1, vertex + 2, vertex, vertex + 2, vertex + 3);
          }
        }
      }

      built++;
    }

    if (buildingColliderPositions.length >= 9 && buildingColliderIndices.length >= 3) {
      const collider = this.RAPIER.ColliderDesc.trimesh(
        new Float32Array(buildingColliderPositions),
        new Uint32Array(buildingColliderIndices)
      ).setFriction(0.8);
      this.physics.createCollider(collider, colliderBody);
    }

    if (windowPositions.length) {
      const windowGeometry = new THREE.BufferGeometry();
      windowGeometry.setAttribute('position', new THREE.Float32BufferAttribute(windowPositions, 3));
      windowGeometry.setIndex(windowIndices);
      windowGeometry.computeVertexNormals();
      this.group.add(new THREE.Mesh(windowGeometry, windowMaterial));
    }
    if (doorPositions.length) {
      const doorGeometry = new THREE.BufferGeometry();
      doorGeometry.setAttribute('position', new THREE.Float32BufferAttribute(doorPositions, 3));
      doorGeometry.setIndex(doorIndices);
      doorGeometry.computeVertexNormals();
      this.group.add(new THREE.Mesh(doorGeometry, doorMaterial));
    }
    if (campusAreas.length && (mappedCampusBuildingCount === 0 ||
        ways.some(feature => feature?.tags?.['dylan:school_fallback'] === 'yes'))) {
      // A mapped school campus without mapped building footprints gets a small visual proxy.
      const campus = campusAreas[0];
      const xs = campus.map(point => point.x), zs = campus.map(point => point.z);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
      const target = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 };
      let schoolCenter = pointInPolygon(target.x, target.z, campus) ? target : null;
      if (!schoolCenter) {
        let best = null, bestDistance = Infinity;
        for (let x = minX + 4; x < maxX; x += 8) {
          for (let z = minZ + 4; z < maxZ; z += 8) {
            if (!pointInPolygon(x, z, campus)) continue;
            const distance = Math.hypot(x - target.x, z - target.z);
            if (distance < bestDistance) { bestDistance = distance; best = { x, z }; }
          }
        }
        schoolCenter = best;
      }
      if (schoolCenter) {
        const schoolWidth = Math.min(62, Math.max(22, (maxX - minX) * 0.38));
        const schoolDepth = Math.min(34, Math.max(16, (maxZ - minZ) * 0.28));
        const wallHeight = 9.4;
        const schoolWall = new THREE.MeshStandardMaterial({ color: 0xc8bea9, map: facadeTexture, roughness: 0.92 });
        const schoolRoof = new THREE.MeshStandardMaterial({ color: 0x565a5d, map: roofTexture, roughness: 0.96 });
        const body = new THREE.Mesh(new THREE.BoxGeometry(schoolWidth, wallHeight, schoolDepth), schoolWall);
        body.position.set(schoolCenter.x, wallHeight / 2, schoolCenter.z);
        body.castShadow = true; body.receiveShadow = true;
        this.group.add(body);
        const roof = new THREE.Mesh(new THREE.BoxGeometry(schoolWidth + 0.8, 0.34, schoolDepth + 0.8), schoolRoof);
        roof.position.set(schoolCenter.x, wallHeight + 0.16, schoolCenter.z);
        roof.castShadow = true; roof.receiveShadow = true;
        this.group.add(roof);
        for (let side = -1; side <= 1; side += 2) {
          for (let column = 0; column < 8; column++) {
            const window = new THREE.Mesh(new THREE.BoxGeometry(2.65, 1.45, 0.14), windowMaterial);
            window.position.set(
              schoolCenter.x - schoolWidth * 0.39 + column * (schoolWidth * 0.78 / 7),
              5.1, schoolCenter.z + side * (schoolDepth / 2 + 0.08)
            );
            this.group.add(window);
          }
        }
        const entrance = new THREE.Mesh(new THREE.BoxGeometry(5.2, 3.0, 0.16), windowMaterial);
        entrance.position.set(schoolCenter.x, 1.8, schoolCenter.z + schoolDepth / 2 + 0.1);
        this.group.add(entrance);
        const collider = this.RAPIER.ColliderDesc.cuboid(schoolWidth / 2, wallHeight / 2, schoolDepth / 2)
          .setTranslation(schoolCenter.x, wallHeight / 2, schoolCenter.z).setFriction(0.85);
        this.physics.createCollider(collider, colliderBody);
        built++;
      }
    }
    this.buildingCount = built;
  }

  addWorldSurfaces(features, terrain = null) {
    this.parkingPolygons = [];
    const grassTexture = createSurfaceTexture('grass');
    const asphaltTexture = createSurfaceTexture('asphalt');
    const materials = {
      park: new THREE.MeshStandardMaterial({ color: 0x587d4f, map: grassTexture, roughness: 1, side: THREE.DoubleSide }),
      garden: new THREE.MeshStandardMaterial({ color: 0x66865a, map: grassTexture, roughness: 1, side: THREE.DoubleSide }),
      woodland: new THREE.MeshStandardMaterial({ color: 0x3e6844, map: grassTexture, roughness: 1, side: THREE.DoubleSide }),
      parking: new THREE.MeshStandardMaterial({ color: 0x45494c, map: asphaltTexture, roughness: 0.98, side: THREE.DoubleSide }),
      water: new THREE.MeshStandardMaterial({
        color: 0x3b8eb8, roughness: 0.27, metalness: 0.06,
        transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide
      })
    };
    const marks = [];
    const waterwayPositions = [];
    const waterwayIndices = [];
    const isWaterway = value => /^(river|canal|stream|ditch)$/.test(String(value || '').toLowerCase());

    for (const feature of features || []) {
      if (feature?.type === 'node') {
        if (feature.tags?.amenity === 'place_of_worship') this.addWorshipMarker(feature, terrain);
        continue;
      }
      const tags = feature?.tags || {};
      const valid = cleanGeoPoints(feature?.geometry);
      if (valid.length < 2) continue;
      const points = valid.map(p => localPoint(Number(p.lat), Number(p.lon), this.origin));
      const waterwayLine = isWaterway(tags.waterway) && valid.length >= 2;

      if (waterwayLine) {
        let width = parseMetricLength(tags.width);
        if (!width) {
          width = tags.waterway === 'river' ? 8 : tags.waterway === 'canal' ? 5.5
            : tags.waterway === 'stream' ? 1.7 : 0.9;
        }
        width = THREE.MathUtils.clamp(width, 0.6, 42);
        for (let i = 0; i < points.length - 1; i++) {
          const a = points[i], b = points[i + 1];
          const dx = b.x - a.x, dz = b.z - a.z;
          const length = Math.hypot(dx, dz);
          if (length < 1.2 || length > 350) continue;
          const nx = -dz / length * width / 2;
          const nz = dx / length * width / 2;
          const baseY = (groundHeightAt(terrain, this.roadSegments, a.x, a.z) +
            groundHeightAt(terrain, this.roadSegments, b.x, b.z)) / 2 + 0.045;
          const vertex = waterwayPositions.length / 3;
          waterwayPositions.push(
            a.x + nx, baseY, a.z + nz,
            a.x - nx, baseY, a.z - nz,
            b.x - nx, baseY, b.z - nz,
            b.x + nx, baseY, b.z + nz
          );
          waterwayIndices.push(vertex, vertex + 2, vertex + 1, vertex, vertex + 3, vertex + 2);
        }
        this.waterCount++;
        continue;
      }

      if (valid.length < 4) continue;
      const polygon = points.slice(0, -1);
      if (polygon.length < 3) continue;
      const xs = polygon.map(p => p.x), zs = polygon.map(p => p.z);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
      const width = maxX - minX, depth = maxZ - minZ;
      if (width < 2 || depth < 2 || width > 1800 || depth > 1800) continue;

      const isWater = tags.natural === 'water' || tags.waterway === 'riverbank' ||
        tags.landuse === 'reservoir' || /^(lake|pond|reservoir|basin)$/.test(String(tags.water || '').toLowerCase());
      const isParking = tags.amenity === 'parking' || tags.parking === 'surface';
      const isWoodland = tags.natural === 'wood' || tags.landuse === 'forest';
      const isPark = /^(park|garden)$/.test(tags.leisure || '') ||
        /^(grass|meadow|village_green|recreation_ground)$/.test(tags.landuse || '');
      if (!isWater && !isParking && !isWoodland && !isPark) continue;

      const shape = new THREE.Shape();
      shape.moveTo(polygon[0].x, -polygon[0].z);
      for (let i = 1; i < polygon.length; i++) shape.lineTo(polygon[i].x, -polygon[i].z);
      shape.closePath();
      const geometry = new THREE.ShapeGeometry(shape);
      const attribute = geometry.getAttribute('position');

      if (isWater) {
        const averageHeight = polygon.reduce((sum, point) =>
          sum + groundHeightAt(terrain, this.roadSegments, point.x, point.z), 0) / polygon.length;
        for (let i = 0; i < attribute.count; i++) {
          attribute.setXYZ(i, attribute.getX(i), averageHeight + 0.045, -attribute.getY(i));
        }
        attribute.needsUpdate = true;
        geometry.computeVertexNormals();
        this.waterCount++;
        const waterMesh = new THREE.Mesh(geometry, materials.water);
        waterMesh.userData.noWorldShadow = true;
        this.group.add(waterMesh);
        continue;
      }

      if (isParking) {
        this.parkingPolygons.push(polygon);
        this.parkingCount++;
      } else this.parkCount++;

      const offset = isParking ? 0.008 : 0.003;
      for (let i = 0; i < attribute.count; i++) {
        const x = attribute.getX(i), z = -attribute.getY(i);
        attribute.setXYZ(i, x, groundHeightAt(terrain, this.roadSegments, x, z) + offset, z);
      }
      attribute.needsUpdate = true;
      applyPlanarUVs(geometry, 8);
      geometry.computeVertexNormals();
      const material = isParking ? materials.parking : isWoodland ? materials.woodland
        : tags.leisure === 'garden' ? materials.garden : materials.park;
      this.group.add(new THREE.Mesh(geometry, material));

      if (isParking) {
        const alongX = width >= depth;
        const minAxis = alongX ? minX : minZ, maxAxis = alongX ? maxX : maxZ;
        for (let cursor = minAxis + 1.8; cursor < maxAxis - 1.2; cursor += 2.5) {
          const a = alongX ? { x: cursor, z: minZ + 0.7 } : { x: minX + 0.7, z: cursor };
          const b = alongX ? { x: cursor, z: maxZ - 0.7 } : { x: maxX - 0.7, z: cursor };
          const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
          if (pointInPolygon(a.x, a.z, polygon) && pointInPolygon(b.x, b.z, polygon) && pointInPolygon(mid.x, mid.z, polygon)) {
            marks.push(a.x, groundHeightAt(terrain, this.roadSegments, a.x, a.z) + 0.055, a.z,
              b.x, groundHeightAt(terrain, this.roadSegments, b.x, b.z) + 0.055, b.z);
          }
        }
      }
    }

    if (waterwayPositions.length) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(waterwayPositions, 3));
      geometry.setIndex(waterwayIndices);
      geometry.computeVertexNormals();
      const waterwayMesh = new THREE.Mesh(geometry, materials.water);
      waterwayMesh.userData.noWorldShadow = true;
      this.group.add(waterwayMesh);
    }
    if (marks.length) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(marks, 3));
      this.group.add(new THREE.LineSegments(geometry,
        new THREE.LineBasicMaterial({ color: 0xe3dfc9, transparent: true, opacity: 0.82 })));
    }
  }
  addWorshipMarker(feature, terrain = null) {
    if (!isValidGeoPoint(feature)) return;
    const point = localPoint(Number(feature.lat), Number(feature.lon), this.origin);
    if (this.buildingFootprints.some(polygon =>
      pointInPolygon(point.x, point.z, polygon) || distanceToPolygonEdge(point.x, point.z, polygon) < 1.5
    )) return;
    if (distanceToRoadEdge(point.x, point.z, this.roadSegments) < 2.5) return;
    const y = groundHeightAt(terrain, this.roadSegments, point.x, point.z);
    const stone = new THREE.MeshStandardMaterial({ color: 0xd8d0bd, roughness: 0.85 });
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.75, 2.3, 0.75), stone);
    post.position.set(point.x, y + 1.15, point.z);
    this.group.add(post);
    if (feature.tags?.religion === 'christian') {
      const vertical = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.35, 0.18), stone);
      vertical.position.set(point.x, y + 2.75, point.z);
      const horizontal = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.18, 0.18), stone);
      horizontal.position.set(point.x, y + 2.88, point.z);
      this.group.add(vertical, horizontal);
    } else {
      const markerTop = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 6), stone);
      markerTop.scale.y = 0.72;
      markerTop.position.set(point.x, y + 2.55, point.z);
      this.group.add(markerTop);
    }
    this.churchCount++;
  }

  addTrees(features, terrain = null) {
    const trees = [];
    const canPlace = (x, z) => {
      if (trees.length >= 700 || distanceToRoadEdge(x, z, this.roadSegments) < 4.2) return false;
      for (const polygon of this.parkingPolygons) {
        if (pointInPolygon(x, z, polygon) || distanceToPolygonEdge(x, z, polygon) < 2.8) return false;
      }
      for (const polygon of this.buildingFootprints) {
        if (pointInPolygon(x, z, polygon) || distanceToPolygonEdge(x, z, polygon) < 2.2) return false;
      }
      return !trees.some(tree => Math.hypot(tree.x - x, tree.z - z) < 4.0);
    };
    const add = (x, z, seed = 0, source = 'mapped') => {
      if (Number.isFinite(x) && Number.isFinite(z) && canPlace(x, z)) trees.push({ x, z, seed, source });
    };

    for (const feature of features || []) {
      if (feature?.type === 'node' && feature.tags?.natural === 'tree' && isValidGeoPoint(feature)) {
        const point = localPoint(Number(feature.lat), Number(feature.lon), this.origin);
        add(point.x, point.z, feature.id || trees.length, 'mapped');
      }
    }
    for (const feature of features || []) {
      if (feature?.tags?.natural !== 'tree_row') continue;
      const points = cleanGeoPoints(feature.geometry).map(p => localPoint(Number(p.lat), Number(p.lon), this.origin));
      for (let i = 0; i < points.length - 1; i++) {
        const a = points[i], b = points[i + 1];
        const length = Math.hypot(b.x - a.x, b.z - a.z), steps = Math.floor(length / 8);
        for (let step = 0; step <= steps; step++) {
          const t = (step + 0.5) / Math.max(1, steps + 1);
          add(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, feature.id || trees.length, 'row');
        }
      }
    }
    for (const feature of features || []) {
      const tags = feature?.tags || {};
      const isWood = tags.natural === 'wood' || tags.landuse === 'forest';
      const isPark = tags.leisure === 'park' || tags.leisure === 'garden';
      if (!isWood && !isPark) continue;
      const polygon = cleanGeoPoints(feature.geometry).map(p => localPoint(Number(p.lat), Number(p.lon), this.origin));
      if (polygon.length < 4) continue;
      const boundary = polygon.slice(0, -1);
      const minX = Math.min(...boundary.map(p => p.x)), maxX = Math.max(...boundary.map(p => p.x));
      const minZ = Math.min(...boundary.map(p => p.z)), maxZ = Math.max(...boundary.map(p => p.z));
      const spacing = isWood ? 11.5 : 18;
      const seed = Math.abs(Number.parseInt(String(feature.id), 10) || 0);
      let made = 0, attempts = 0;
      for (let x = minX + 5; x < maxX && made < 150 && attempts < 850; x += spacing) {
        for (let z = minZ + 5; z < maxZ && made < 150 && attempts < 850; z += spacing) {
          attempts++;
          const jx = ((Math.sin((seed + x * 13.7 + z) * 0.17) + 1) / 2) * 5;
          const jz = ((Math.cos((seed + z * 9.1 + x) * 0.13) + 1) / 2) * 5;
          const px = x + jx, pz = z + jz;
          if (pointInPolygon(px, pz, boundary)) {
            const before = trees.length;
            add(px, pz, seed + made, 'woodland');
            if (trees.length > before) made++;
          }
          if (trees.length >= 700) break;
        }
        if (trees.length >= 700) break;
      }
    }
    for (const path of this.roadPaths || []) {
      if (trees.length >= 700) break;
      if (!/^(residential|living_street|tertiary|unclassified)$/.test(path.highway) || path.lit === 'no') continue;
      let walked = 0, nextAt = 28 + (Math.abs(Number.parseInt(path.id,10)||0)%12);
      const pts = path.points || [];
      for (let i=0;i<pts.length-1&&trees.length<700;i++) {
        const a=pts[i],b=pts[i+1],dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz);
        if(len<10){walked+=len;continue;}
        while(nextAt<walked+len&&trees.length<700){
          const t=(nextAt-walked)/len,side=Math.floor(nextAt/32)%2?1:-1,offset=path.width/2+7;
          const nx=-dz/len,nz=dx/len;
          add(a.x+dx*t+nx*offset*side,a.z+dz*t+nz*offset*side,String(path.id)+':'+Math.round(nextAt),'street');
          nextAt+=36+(Math.abs(Number.parseInt(path.id,10)||0)%10);
        }
        walked+=len;
      }
    }
    for (const yard of this.residentialYards) {
      if (trees.length >= 700) break;
      const candidates = [
        [yard.minX - 5.5, yard.centerZ + 2], [yard.maxX + 5.5, yard.centerZ - 2],
        [yard.centerX + 2, yard.minZ - 5.5], [yard.centerX - 2, yard.maxZ + 5.5]
      ];
      const seed = Math.abs(Number.parseInt(String(yard.id), 10) || trees.length);
      let placed = 0;
      for (let i = 0; i < candidates.length && placed < 2; i++) {
        const before = trees.length;
        add(candidates[i][0], candidates[i][1], seed + i, 'yard');
        if (trees.length > before) placed++;
      }
    }
    if (!trees.length) { this.treeCount = 0; return; }

    const trunkGeometry = new THREE.CylinderGeometry(0.14, 0.2, 2.45, 7);
    const trunkMaterial = new THREE.MeshStandardMaterial({ color: 0x594332, roughness: 1 });
    const broadGeometry = new THREE.SphereGeometry(1.75, 9, 7);
    const broadMaterial = new THREE.MeshStandardMaterial({ color: 0x477a40, roughness: 1 });
    const pineGeometry = new THREE.ConeGeometry(1.8, 4.5, 7);
    const pineMaterial = new THREE.MeshStandardMaterial({ color: 0x315d3b, roughness: 1 });
    const greens = [0x477b42, 0x568849, 0x3f713c, 0x6b914c, 0x4b824b];
    const makeBatch = (geometry, material, records) => {
      if (!records.length) return null;
      const mesh = new THREE.InstancedMesh(geometry, material, records.length);
      records.forEach((record, i) => {
        mesh.setMatrixAt(i, record.matrix);
        mesh.setColorAt(i, new THREE.Color(record.color));
      });
      mesh.instanceMatrix.needsUpdate = true;
      return mesh;
    };
    const trunks = [], broad = [], pines = [];
    trees.forEach((tree, index) => {
      const seed = Math.abs(Number.parseInt(String(tree.seed), 10) || index);
      const scale = 0.85 + (seed % 6) * 0.075;
      const y = groundHeightAt(terrain, this.roadSegments, tree.x, tree.z);
      const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (seed % 6) * 0.45);
      trunks.push({ matrix: new THREE.Matrix4().compose(new THREE.Vector3(tree.x, y + 1.225 * scale, tree.z),
        rotation, new THREE.Vector3(scale, scale, scale)), color: 0xffffff });
      const pine = seed % 4 === 0 || tree.source === 'row';
      const matrix = new THREE.Matrix4().compose(new THREE.Vector3(tree.x, y + (pine ? 3.75 : 3.15) * scale, tree.z),
        rotation, pine ? new THREE.Vector3(scale, scale, scale)
          : new THREE.Vector3(scale * 1.15, scale * 1.18, scale * 1.08));
      (pine ? pines : broad).push({ matrix, color: greens[seed % greens.length] });
    });
    const trunkMesh = makeBatch(trunkGeometry, trunkMaterial, trunks);
    const broadMesh = makeBatch(broadGeometry, broadMaterial, broad);
    const pineMesh = makeBatch(pineGeometry, pineMaterial, pines);
    // Batched vegetation does not cast or receive shadows. This saves three
    // large shadow draw passes per streamed chunk on integrated GPUs.
    [trunkMesh, broadMesh, pineMesh].filter(Boolean).forEach(mesh => {
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      // Preserve this through the final world-wide receiveShadow pass.
      mesh.userData.noWorldShadow = true;
    });
    if (trunkMesh) this.group.add(trunkMesh);
    if (broadMesh) this.group.add(broadMesh);
    if (pineMesh) this.group.add(pineMesh);
    this.treeCount = trees.length;
  }

  stopStreaming() {
    this.streamGeneration++;
    this.streamActive = false;
    this.streamQueue.length = 0;
  }

  seedStreamingData(roads, buildings, features) {
    this.streamSeenIds = new Set();
    const addIds = (kind, records) => {
      for (const feature of records || []) {
        const identity = feature && feature.id !== undefined ? String(feature.id)
          : JSON.stringify(feature && feature.geometry ? feature.geometry[0] : null);
        this.streamSeenIds.add(kind + ':' + String(feature?.type || 'way') + ':' + identity);
      }
    };
    addIds('roads', roads);
    addIds('buildings', buildings);
    addIds('features', features);
  }

  getStreamingStatus() {
    const areas = 1 + this.streamChunks.size;
    const queued = this.streamQueue.length;
    return 'Progressive map: ' + areas + ' areas loaded' +
      (queued ? ' · ' + queued + ' nearby areas queued' : ' · nearby areas up to date');
  }

  notifyStreamingStatus() {
    if (typeof this.onStreamingStatus === 'function') {
      try { this.onStreamingStatus(this.getStreamingStatus()); } catch (error) {
        console.warn('Streaming status listener failed:', error);
      }
    }
  }

  updateStreamingPosition(x, z) {
    if (!this.streamActive || !Number.isFinite(x) || !Number.isFinite(z)) return;
    const cellX = Math.round(x / STREAM_CHUNK_METERS);
    const cellZ = Math.round(z / STREAM_CHUNK_METERS);
    const changed = cellX !== this.streamCurrentCell.x || cellZ !== this.streamCurrentCell.z;
    this.streamCurrentCell = { x: cellX, z: cellZ };

    // Keep the current cell and its eight neighbours ready around the moving car.
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const cx = cellX + dx, cz = cellZ + dz;
        const key = cx + ',' + cz;
        if ((cx === 0 && cz === 0) || this.streamChunks.has(key)) continue;
        const pendingKey = this.streamGeneration + ':' + key;
        if (this.streamPending.has(pendingKey)) continue;
        const failedAt = this.streamFailures.get(key) || 0;
        if (failedAt && Date.now() - failedAt < 45000) continue;
        if (!this.streamQueue.some(item => item.key === key)) {
          this.streamQueue.push({ key, x: cx, z: cz });
        }
      }
    }

    this.pruneStreamingChunks();
    this.streamQueue.sort((a, b) =>
      Math.hypot(a.x - cellX, a.z - cellZ) - Math.hypot(b.x - cellX, b.z - cellZ));
    if (changed || this.streamQueue.length) this.pumpStreamQueue();
    if (changed) this.notifyStreamingStatus();
  }

  pruneStreamingChunks() {
    const center = this.streamCurrentCell;
    const activeReferences = new Set();
    for (const chunk of this.streamChunks.values()) {
      const inRange = Math.max(Math.abs(chunk.x - center.x), Math.abs(chunk.z - center.z)) <= 1;
      if (inRange) for (const id of chunk.sharedIds || []) activeReferences.add(id);
    }
    for (const [key, chunk] of this.streamChunks) {
      const farX = Math.abs(chunk.x - center.x);
      const farZ = Math.abs(chunk.z - center.z);
      const stillNeeded = (chunk.ids || []).some(id => activeReferences.has(id));
      if (Math.max(farX, farZ) > 1 && !stillNeeded) this.disposeStreamChunk(chunk, true);
    }
    this.streamQueue = this.streamQueue.filter(item =>
      Math.max(Math.abs(item.x - center.x), Math.abs(item.z - center.z)) <= 1);
  }

  disposeStreamChunk(chunk, removeFromMap = true) {
    if (!chunk) return;
    for (const body of chunk.bodies || []) {
      try { this.physics.removeRigidBody(body); } catch (error) {
        console.warn('Could not remove a streamed collision body:', error);
      }
    }
    if (chunk.group) {
      chunk.group.traverse(object => {
        if (object.geometry) object.geometry.dispose();
        if (object.material) {
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach(material => {
            if (material.map) material.map.dispose();
            material.dispose();
          });
        }
      });
      this.scene.remove(chunk.group);
    }
    for (const id of chunk.ids || []) this.streamSeenIds.delete(id);
    if (chunk.counts) {
      this.roadCount = Math.max(0, this.roadCount - chunk.counts.roads);
      this.buildingCount = Math.max(0, this.buildingCount - chunk.counts.buildings);
      this.treeCount = Math.max(0, this.treeCount - chunk.counts.trees);
      this.parkingCount = Math.max(0, this.parkingCount - chunk.counts.parkingLots);
      this.parkCount = Math.max(0, this.parkCount - chunk.counts.parks);
      this.waterCount = Math.max(0, this.waterCount - chunk.counts.water);
      this.churchCount = Math.max(0, this.churchCount - chunk.counts.churches);
      this.schoolCount = Math.max(0, this.schoolCount - (chunk.counts.schools || 0));
    }
    if (removeFromMap && chunk.key) this.streamChunks.delete(chunk.key);
  }

  async pumpStreamQueue() {
    if (this.streamWorker || !this.streamActive) return;
    this.streamWorker = true;
    const generation = this.streamGeneration;
    try {
      while (this.streamActive && generation === this.streamGeneration && this.streamQueue.length) {
        const center = this.streamCurrentCell;
        this.streamQueue.sort((a, b) =>
          Math.hypot(a.x - center.x, a.z - center.z) - Math.hypot(b.x - center.x, b.z - center.z));
        const next = this.streamQueue.shift();
        if (!next || this.streamChunks.has(next.key)) continue;
        try {
          await this.loadStreamingChunk(next.x, next.z, generation);
        } catch (error) {
          this.streamFailures.set(next.key, Date.now());
          console.warn('Progressive map area could not load (' + next.key + '):', error);
        }
        this.notifyStreamingStatus();
      }
    } finally {
      this.streamWorker = false;
      if (this.streamActive && this.streamQueue.length) this.pumpStreamQueue();
    }
  }

  async loadStreamingChunk(cellX, cellZ, generation = this.streamGeneration) {
    const key = cellX + ',' + cellZ;
    if ((cellX === 0 && cellZ === 0) || this.streamChunks.has(key)) return this.streamChunks.get(key) || null;
    const pendingKey = generation + ':' + key;
    if (this.streamPending.has(pendingKey)) return this.streamPending.get(pendingKey);

    const task = (async () => {
      const radius = STREAM_QUERY_RADIUS;
      const centerX = cellX * STREAM_CHUNK_METERS;
      const centerZ = cellZ * STREAM_CHUNK_METERS;
      const centerLat = Number(this.origin.lat) - centerZ / 111320;
      const centerLon = Number(this.origin.lon) +
        centerX / (111320 * Math.max(0.2, Math.cos(Number(this.origin.lat) * Math.PI / 180)));
      const latDelta = radius / 111320;
      const lonDelta = radius / (111320 * Math.max(0.2, Math.cos(centerLat * Math.PI / 180)));
      const bbox = [
        centerLat - latDelta, centerLon - lonDelta,
        centerLat + latDelta, centerLon + lonDelta
      ].map(value => value.toFixed(6)).join(',');

      const quietStatus = () => {};
      const roadQuery = '[out:json][timeout:25];way(around:' + radius + ',' + centerLat +
        ',' + centerLon + ')["highway"~"^(' + ROAD_TYPES + ')$"];out geom 5000;';
      const buildingQuery = '[out:json][timeout:22];(' +
        'way(around:' + radius + ',' + centerLat + ',' + centerLon + ')["building"];' +
        'relation(around:' + radius + ',' + centerLat + ',' + centerLon + ')["building"];' +
        'way(around:' + radius + ',' + centerLat + ',' + centerLon + ')["building:part"];' +
        'relation(around:' + radius + ',' + centerLat + ',' + centerLon + ')["building:part"];' +
        'way(around:' + radius + ',' + centerLat + ',' + centerLon + ')["amenity"~"^(school|college|university|kindergarten|place_of_worship)$"];' +
        'relation(around:' + radius + ',' + centerLat + ',' + centerLon + ')["amenity"~"^(school|college|university|kindergarten|place_of_worship)$"];' +
        'way(around:' + radius + ',' + centerLat + ',' + centerLon + ')["landuse"="education"];' +
        'relation(around:' + radius + ',' + centerLat + ',' + centerLon + ')["landuse"="education"];' +
        'node(around:' + radius + ',' + centerLat + ',' + centerLon + ')["amenity"~"^(school|college|university|kindergarten|place_of_worship)$"];' +
        ');out geom(' + bbox + ') 1600;';
      const featureQuery = '[out:json][timeout:22];(' +
        'way(around:' + radius + ',' + centerLat + ',' + centerLon + ')["amenity"~"^(parking|place_of_worship)$"];' +
        'relation(around:' + radius + ',' + centerLat + ',' + centerLon + ')["amenity"~"^(parking|place_of_worship)$"];' +
        'way(around:' + radius + ',' + centerLat + ',' + centerLon + ')["parking"="surface"];' +
        'relation(around:' + radius + ',' + centerLat + ',' + centerLon + ')["parking"="surface"];' +
        'way(around:' + radius + ',' + centerLat + ',' + centerLon + ')["leisure"~"^(park|garden)$"];' +
        'relation(around:' + radius + ',' + centerLat + ',' + centerLon + ')["leisure"~"^(park|garden)$"];' +
        'way(around:' + radius + ',' + centerLat + ',' + centerLon + ')["landuse"~"^(forest|grass|meadow|village_green|recreation_ground|reservoir)$"];' +
        'relation(around:' + radius + ',' + centerLat + ',' + centerLon + ')["landuse"~"^(forest|grass|meadow|village_green|recreation_ground|reservoir)$"];' +
        'way(around:' + radius + ',' + centerLat + ',' + centerLon + ')["natural"~"^(wood|tree_row|water)$"];' +
        'relation(around:' + radius + ',' + centerLat + ',' + centerLon + ')["natural"~"^(wood|water)$"];' +
        'way(around:' + radius + ',' + centerLat + ',' + centerLon + ')["waterway"~"^(river|canal|stream|ditch|riverbank)$"];' +
        'relation(around:' + radius + ',' + centerLat + ',' + centerLon + ')["waterway"="riverbank"];' +
        'way(around:' + radius + ',' + centerLat + ',' + centerLon + ')["water"~"^(lake|pond|reservoir|basin)$"];' +
        'node(around:' + radius + ',' + centerLat + ',' + centerLon + ')["natural"="tree"];' +
        'node(around:' + radius + ',' + centerLat + ',' + centerLon + ')["amenity"="place_of_worship"];' +
        'node(around:' + radius + ',' + centerLat + ',' + centerLon + ')["man_made"="street_lamp"];' +
        'node(around:' + radius + ',' + centerLat + ',' + centerLon + ')["highway"~"^(traffic_signals|stop|give_way)$"];' +
        'node(around:' + radius + ',' + centerLat + ',' + centerLon + ')["traffic_sign"];' +
        ');out geom 1600;';

      if (generation !== this.streamGeneration || !this.streamActive) return null;
      const roadsRaw = await this.fetchWays(roadQuery, centerLat, centerLon, quietStatus, 'roads', 4, true);
      if (generation !== this.streamGeneration || !this.streamActive) return null;
      const [overpassBuildingsRaw, vectorBuildingsRaw, featuresRaw] = await Promise.all([
        this.fetchWays(buildingQuery, centerLat, centerLon, quietStatus, 'buildings', 2, false)
          .catch(error => { console.warn('Streamed Overpass buildings unavailable:', error); return []; }),
        this.fetchVectorTileBuildings(centerLat, centerLon, radius, quietStatus)
          .catch(error => { console.warn('Streamed OpenFreeMap buildings unavailable:', error); return []; }),
        this.fetchWays(featureQuery, centerLat, centerLon, quietStatus, 'features', 2, false)
          .catch(error => { console.warn('Streamed neighborhood features unavailable:', error); return []; })
      ]);
      if (generation !== this.streamGeneration || !this.streamActive) return null;
      const buildingsRaw = this.mergeBuildingFeatures(overpassBuildingsRaw, vectorBuildingsRaw);

      const ids = [];
      const sharedIds = [];
      const unique = (records, kind) => {
        const result = [];
        for (const feature of records || []) {
          const identity = feature && feature.id !== undefined ? String(feature.id)
            : JSON.stringify(feature && feature.geometry ? feature.geometry[0] : null);
          const id = kind + ':' + String(feature?.type || 'way') + ':' + identity;
          if (this.streamSeenIds.has(id)) {
            sharedIds.push(id);
            continue;
          }
          this.streamSeenIds.add(id);
          ids.push(id);
          result.push(feature);
        }
        return result;
      };
      const roads = unique(roadsRaw, 'roads');
      const buildings = unique(buildingsRaw, 'buildings');
      const features = unique(featuresRaw, 'features');
      if (!roads.length && !buildings.length && !features.length) {
        if (roadsRaw.length || buildingsRaw.length || featuresRaw.length) {
          const emptyChunk = { key, x: cellX, z: cellZ, group: null, bodies: [], ids, sharedIds, roadSegments: [],
            counts: { roads: 0, buildings: 0, trees: 0, parkingLots: 0, parks: 0, water: 0, churches: 0 } };
          this.streamChunks.set(key, emptyChunk);
          return emptyChunk;
        }
        throw new Error('No mapped roads, buildings, or neighborhood features were returned for this area.');
      }

      await new Promise(resolve => requestAnimationFrame(() => resolve()));
      if (generation !== this.streamGeneration || !this.streamActive) {
        for (const id of ids) this.streamSeenIds.delete(id);
        return null;
      }

      const saved = {
        group: this.group, staticBodies: this.staticBodies,
        roadSegments: this.roadSegments, roadPaths: this.roadPaths,
        buildingFootprints: this.buildingFootprints,
        residentialYards: this.residentialYards, parkingPolygons: this.parkingPolygons,
        roadCount: this.roadCount, buildingCount: this.buildingCount, treeCount: this.treeCount,
        parkingCount: this.parkingCount, parkCount: this.parkCount, waterCount: this.waterCount,
        churchCount: this.churchCount, schoolCount: this.schoolCount,
      roadSurfaceMesh: this.roadSurfaceMesh, roadMarkingObjects: this.roadMarkingObjects
      };
      const group = new THREE.Group();
      const bodies = [];
      this.group = group;
      this.staticBodies = bodies;
      this.roadSegments = [];
      this.roadPaths = [];
      this.buildingFootprints = [];
      this.residentialYards = [];
      this.parkingPolygons = [];
      this.roadCount = roads.filter(feature => feature?.type === 'way').length;
      this.buildingCount = 0;
      this.treeCount = 0;
      this.parkingCount = 0;
      this.parkCount = 0;
      this.waterCount = 0;
      this.churchCount = 0;
      this.schoolCount = 0;
      this.roadSurfaceMesh = null;
      this.roadMarkingObjects = [];

      try {
        if (roads.length) {
          this.addRoads(roads);
        }
        if (buildings.length) this.addBuildings(buildings);
        if (features.length) this.addWorldSurfaces(features, null);
        this.addRoadOverlay();
        if (features.length) this.addTrees(features, null);
        if (this.roadPaths.length) this.addRoadFurniture(this.roadPaths,features,null);
        if (generation !== this.streamGeneration || !this.streamActive) {
          for (const body of bodies) this.physics.removeRigidBody(body);
          return null;
        }
        this.scene.add(group);
        const counts = {
          roads: this.roadCount, buildings: this.buildingCount, trees: this.treeCount,
          parkingLots: this.parkingCount, parks: this.parkCount, water: this.waterCount,
          churches: this.churchCount, schools: this.schoolCount
        };
        const chunk = {
          key, x: cellX, z: cellZ, group, bodies, ids, sharedIds,
          roadSegments: this.roadSegments.slice(), roadPaths: this.roadPaths.slice(),
          parkingPolygons: this.parkingPolygons.slice(), counts
        };
        this.streamChunks.set(key, chunk);
        this.roadCount = saved.roadCount + counts.roads;
        this.buildingCount = saved.buildingCount + counts.buildings;
        this.treeCount = saved.treeCount + counts.trees;
        this.parkingCount = saved.parkingCount + counts.parkingLots;
        this.parkCount = saved.parkCount + counts.parks;
        this.waterCount = saved.waterCount + counts.water;
        this.churchCount = saved.churchCount + counts.churches;
        this.schoolCount = saved.schoolCount + counts.schools;
        this.streamFailures.delete(key);
        return chunk;
      } catch (error) {
        for (const id of ids) this.streamSeenIds.delete(id);
        for (const body of bodies) {
          try { this.physics.removeRigidBody(body); } catch (_) {}
        }
        group.traverse(object => {
          if (object.geometry) object.geometry.dispose();
          if (object.material) {
            const materials = Array.isArray(object.material) ? object.material : [object.material];
            materials.forEach(material => material.dispose());
          }
        });
        throw error;
      } finally {
        this.group = saved.group;
        this.staticBodies = saved.staticBodies;
        this.roadSegments = saved.roadSegments;
        this.roadPaths = saved.roadPaths;
        this.buildingFootprints = saved.buildingFootprints;
        this.residentialYards = saved.residentialYards;
        this.parkingPolygons = saved.parkingPolygons;
        this.roadSurfaceMesh = saved.roadSurfaceMesh;
        this.roadMarkingObjects = saved.roadMarkingObjects;
        if (!this.streamChunks.has(key)) {
          this.roadCount = saved.roadCount;
          this.buildingCount = saved.buildingCount;
          this.treeCount = saved.treeCount;
          this.parkingCount = saved.parkingCount;
          this.parkCount = saved.parkCount;
          this.waterCount = saved.waterCount;
          this.churchCount = saved.churchCount;
          this.schoolCount = saved.schoolCount;
        }
      }
    })();

    this.streamPending.set(pendingKey, task);
    try {
      return await task;
    } finally {
      this.streamPending.delete(pendingKey);
    }
  }

  getTrafficRoadPaths() {
    const paths=this.roadPaths.slice();
    for(const chunk of this.streamChunks.values())if(chunk.roadPaths)paths.push(...chunk.roadPaths);
    return paths;
  }
  getAllParkingPolygons() {
    const polygons=this.parkingPolygons.slice();
    for(const chunk of this.streamChunks.values())if(chunk.parkingPolygons)polygons.push(...chunk.parkingPolygons);
    return polygons;
  }

  async prepareLocation(lat, lon) {
    if (!this.streamActive || !this.origin) throw new Error('The Hampton world is not ready for a destination yet.');
    const target = localPoint(Number(lat), Number(lon), this.origin);
    const cellX = Math.round(target.x / STREAM_CHUNK_METERS);
    const cellZ = Math.round(target.z / STREAM_CHUNK_METERS);
    if (cellX !== 0 || cellZ !== 0) await this.loadStreamingChunk(cellX, cellZ, this.streamGeneration);
    this.updateStreamingPosition(target.x, target.z);
    const spawn = this.findSpawnNear(target.x, target.z);
    if (Math.hypot(spawn.x - target.x, spawn.z - target.z) > STREAM_QUERY_RADIUS * 0.9) {
      throw new Error('No nearby mapped road was found at that destination. Choose a point closer to a road.');
    }
    return spawn;
  }

  findSpawnNear(targetX, targetZ) {
    let best = null;
    const consider = segments => {
      for (const segment of segments || []) {
        const dx = segment.b.x - segment.a.x;
        const dz = segment.b.z - segment.a.z;
        const lengthSquared = dx * dx + dz * dz || 1;
        const t = THREE.MathUtils.clamp(
          ((targetX - segment.a.x) * dx + (targetZ - segment.a.z) * dz) / lengthSquared, 0, 1);
        const x = segment.a.x + dx * t;
        const z = segment.a.z + dz * t;
        const distance = Math.hypot(targetX - x, targetZ - z);
        if (!best || distance < best.distance) best = { x, z, dx, dz, distance };
      }
    };
    consider(this.roadSegments);
    for (const chunk of this.streamChunks.values()) consider(chunk.roadSegments);
    if (!best) return { x: targetX, z: targetZ, yaw: -Math.PI / 2 };
    const length = Math.hypot(best.dx, best.dz) || 1;
    return { x: best.x, z: best.z, yaw: Math.atan2(-best.dz / length, best.dx / length) };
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
