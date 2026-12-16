// OpenFreeMap building vector-tile reader, adapted from Drive.Earth.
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
function makeTags(props, osmId) {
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
    // Approximate the wall-floor count after reserving room for the generated roof.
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

self.onmessage = async ({ data }) => {
  try {
    const response = await fetch(data.url, {
      headers: { 'Accept': 'application/vnd.mapbox-vector-tile, application/x-protobuf' },
      signal: AbortSignal.timeout(14000)
    });
    if (response.status === 404) {
      self.postMessage({ features: [] });
      return;
    }
    if (!response.ok) throw new Error('Vector tile returned HTTP ' + response.status);
    const tile = decode(await response.arrayBuffer(), new Set(['building']));
    const layer = tile.building;
    if (!layer || !Array.isArray(layer.features)) {
      self.postMessage({ features: [] });
      return;
    }

    const output = [];
    for (let featureIndex = 0; featureIndex < layer.features.length && output.length < 1600; featureIndex++) {
      const feature = layer.features[featureIndex];
      if (feature.type !== 3 || !Array.isArray(feature.parts)) continue;
      let largest = null, largestArea = 0;
      for (const ring of feature.parts) {
        if (!Array.isArray(ring) || ring.length < 6) continue;
        const area = signedArea(ring);
        if (area > largestArea) {
          largest = ring;
          largestArea = area;
        }
      }
      if (!largest) continue;

      const osmId = feature.props?.osm_id ?? feature.id ??
        ('tile-' + data.z + '-' + data.x + '-' + data.y + '-' + featureIndex);
      const geometry = [];
      for (let i = 0; i + 1 < largest.length; i += 2) {
        geometry.push(tilePointToGeo(largest[i], largest[i + 1], layer.extent, data.x, data.y, data.z));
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
        tags: makeTags(feature.props || {}, osmId),
        geometry
      });
    }
    self.postMessage({ features: output });
  } catch (error) {
    self.postMessage({ error: error && error.message ? error.message : String(error) });
  }
};
