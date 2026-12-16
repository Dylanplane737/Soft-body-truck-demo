// OpenFreeMap vector-tile reader for buildings and road lines.
// Runs in a Web Worker so protobuf parsing and coordinate conversion stay off the main thread.
import { decode } from './mvt.js';

function signedArea(ring) {
  let area = 0;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    area += ring[j] * ring[i + 1] - ring[i] * ring[j + 1];
  }
  return area;
}
function tilePointToGeo(px, py, extent, tileX, tileY, zoom) {
  const scale = 2 ** zoom;
  const x = (tileX + px / extent) / scale;
  const y = (tileY + py / extent) / scale;
  const lon = x * 360 - 180;
  const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;
  return { lat, lon };
}
function makeBuildingTags(props, osmId) {
  const tags = { ...props };
  const rawType = String(props.building || props.type || props.kind || props.class || 'yes').toLowerCase();
  tags.building = rawType === 'building' || rawType === 'building:part' || rawType === 'part' ? 'yes' : rawType;
  if (/^(residential|commercial|industrial|retail|office|warehouse)$/.test(rawType) &&
      !tags['building:use'] && !tags.use) tags['building:use'] = rawType;

  const renderHeight = Number(props.render_height ?? props.height ?? 8);
  const renderMinHeight = Number(props.render_min_height ?? props.min_height ?? 0);
  const base = Number.isFinite(renderMinHeight) && renderMinHeight > 0 ? renderMinHeight : 0;
  const height = Number.isFinite(renderHeight) && renderHeight > base ? renderHeight - base : 8;
  tags.height = String(height);
  if (!props.levels && !props['building:levels']) {
    tags['building:levels'] = String(Math.max(1, Math.min(3, Math.floor(Math.max(0.1, height - 1.3) / 2.85))));
  }
  if (base > 0) tags.min_height = String(base);

  const buildingColour = props['building:colour'] || props.building_colour ||
    props.building_color || props.colour || props.color;
  const roofColour = props['roof:colour'] || props.roof_colour || props.roof_color;
  if (buildingColour) tags['building:colour'] = String(buildingColour);
  if (roofColour) tags['roof:colour'] = String(roofColour);
  if (!tags.name && (props.name_en || props.name_latin)) tags.name = props.name_en || props.name_latin;
  if (props.levels && !tags['building:levels']) tags['building:levels'] = String(props.levels);
  if (osmId !== null && osmId !== undefined) tags['dylan:osm_id'] = String(osmId);
  tags['dylan:osm_type'] = String(props.osm_type || 'way');
  tags['dylan:source'] = 'openfreemap-vector-tile';
  return tags;
}
const ROAD_CLASS = {
  motorway: 'motorway',
  trunk: 'trunk',
  primary: 'primary',
  secondary: 'secondary',
  tertiary: 'tertiary',
  minor: 'residential',
  service: 'service',
  track: 'track',
  raceway: 'road',
  busway: 'tertiary'
};
function makeRoadTags(props) {
  const roadClass = String(props.class || '').toLowerCase();
  const baseClass = roadClass.replace(/_construction$/, '');
  let highway = ROAD_CLASS[baseClass];
  if (!highway) return null;
  if (Number(props.ramp) === 1 && /^(motorway|trunk|primary|secondary|tertiary)$/.test(highway)) {
    highway += '_link';
  }
  const tags = {
    highway,
    'dylan:source': 'openfreemap-vector-tile',
    'dylan:road_class': roadClass
  };
  for (const key of ['name', 'ref', 'surface', 'service', 'network']) {
    if (props[key] !== undefined && props[key] !== null && String(props[key]).length) tags[key] = String(props[key]);
  }
  if (props.oneway !== undefined && props.oneway !== null) {
    const oneway = Number(props.oneway);
    tags.oneway = oneway === -1 ? '-1' : oneway === 1 ? 'yes' : 'no';
  }
  if (props.brunnel === 'bridge') tags.bridge = 'yes';
  if (props.brunnel === 'tunnel') tags.tunnel = 'yes';
  if (props.access === 'no') tags.access = 'no';
  return tags;
}

self.onmessage = async ({ data }) => {
  try {
    const response = await fetch(data.url, {
      headers: { 'Accept': 'application/vnd.mapbox-vector-tile, application/x-protobuf' },
      signal: AbortSignal.timeout(14000)
    });
    if (response.status === 404) {
      self.postMessage({ features: [], roads: [] });
      return;
    }
    if (!response.ok) throw new Error('Vector tile returned HTTP ' + response.status);
    const tile = decode(await response.arrayBuffer(), new Set(['building', 'transportation']));
    const buildingLayer = tile.building;
    const roadLayer = tile.transportation;
    const output = [];
    const roads = [];

    if (buildingLayer && Array.isArray(buildingLayer.features)) {
      for (let featureIndex = 0; featureIndex < buildingLayer.features.length && output.length < 1600; featureIndex++) {
        const feature = buildingLayer.features[featureIndex];
        if (feature.type !== 3 || !Array.isArray(feature.parts)) continue;
        let largest = null, largestArea = 0;
        for (const ring of feature.parts) {
          if (!Array.isArray(ring) || ring.length < 6) continue;
          const area = signedArea(ring);
          if (Math.abs(area) > largestArea) {
            largest = ring;
            largestArea = Math.abs(area);
          }
        }
        if (!largest) continue;

        const osmId = feature.props?.osm_id ?? feature.id ??
          ('tile-' + data.z + '-' + data.x + '-' + data.y + '-' + featureIndex);
        const geometry = [];
        for (let i = 0; i + 1 < largest.length; i += 2) {
          geometry.push(tilePointToGeo(largest[i], largest[i + 1], buildingLayer.extent, data.x, data.y, data.z));
        }
        if (geometry.length < 3) continue;
        const first = geometry[0], last = geometry[geometry.length - 1];
        if (Math.abs(first.lat - last.lat) > 1e-9 || Math.abs(first.lon - last.lon) > 1e-9) {
          geometry.push({ lat: first.lat, lon: first.lon });
        }
        if (geometry.length < 4) continue;
        output.push({
          type: 'way',
          id: String(osmId),
          tags: makeBuildingTags(feature.props || {}, osmId),
          geometry
        });
      }
    }

    if (roadLayer && Array.isArray(roadLayer.features)) {
      for (let featureIndex = 0; featureIndex < roadLayer.features.length && roads.length < 4000; featureIndex++) {
        const feature = roadLayer.features[featureIndex];
        if (feature.type !== 2 || !Array.isArray(feature.parts)) continue;
        const tags = makeRoadTags(feature.props || {});
        if (!tags) continue;
        for (let partIndex = 0; partIndex < feature.parts.length; partIndex++) {
          const part = feature.parts[partIndex];
          if (!Array.isArray(part) || part.length < 4) continue;
          const geometry = [];
          for (let i = 0; i + 1 < part.length; i += 2) {
            const point = tilePointToGeo(part[i], part[i + 1], roadLayer.extent, data.x, data.y, data.z);
            const previous = geometry[geometry.length - 1];
            if (!previous || Math.abs(previous.lat - point.lat) > 1e-10 ||
                Math.abs(previous.lon - point.lon) > 1e-10) geometry.push(point);
          }
          if (geometry.length < 2) continue;
          const osmId = feature.props?.osm_id ?? feature.id ?? 'unknown';
          roads.push({
            type: 'way',
            id: String(osmId) + '-tile-' + data.z + '-' + data.x + '-' + data.y + '-' + featureIndex + '-' + partIndex,
            tags: { ...tags },
            geometry
          });
        }
      }
    }
    self.postMessage({ features: output, roads });
  } catch (error) {
    self.postMessage({ error: error && error.message ? error.message : String(error) });
  }
};
