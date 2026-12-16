// Compact Mapbox Vector Tile decoder used by Drive.Earth's building-tile pipeline.
// Keeps the source feature ID so Dylan.Earth can merge adjacent tile results.
const td = new TextDecoder();

function readVarint(p) {
  let result = 0, shift = 0;
  while (p.i < p.b.length) {
    const byte = p.b[p.i++];
    result += (byte & 127) * 2 ** shift;
    if (!(byte & 128)) return result;
    shift += 7;
    if (shift > 49) throw new Error('Invalid vector-tile varint.');
  }
  throw new Error('Unexpected end of vector-tile data.');
}
function eachField(bytes, start, end, callback) {
  const p = { b: bytes, i: start };
  while (p.i < end) {
    const key = readVarint(p), field = key >>> 3, wire = key & 7;
    if (wire === 0) callback(field, readVarint(p), 0, 0);
    else if (wire === 2) {
      const length = readVarint(p), from = p.i, to = from + length;
      if (to > end) throw new Error('Invalid vector-tile field length.');
      callback(field, 0, from, to);
      p.i = to;
    } else if (wire === 1 || wire === 5) {
      const length = wire === 1 ? 8 : 4, from = p.i, to = from + length;
      if (to > end) throw new Error('Invalid vector-tile field length.');
      callback(field, 0, from, to);
      p.i = to;
    } else throw new Error('Unsupported vector-tile wire type.');
  }
}
function readValue(bytes, start, end) {
  let value = null;
  eachField(bytes, start, end, (field, number, from, to) => {
    if (field === 1) value = td.decode(bytes.subarray(from, to));
    else if (field === 2 && to - from >= 4) value = new DataView(bytes.buffer, bytes.byteOffset + from, 4).getFloat32(0, true);
    else if (field === 3 && to - from >= 8) value = new DataView(bytes.buffer, bytes.byteOffset + from, 8).getFloat64(0, true);
    else if (field === 6) value = number % 2 ? -(number + 1) / 2 : number / 2;
    else if (field === 7) value = Boolean(number);
    else if (field === 4 || field === 5) value = number;
  });
  return value;
}
function decodeGeometry(commands) {
  const rings = [];
  let current = null, x = 0, y = 0;
  for (let i = 0; i < commands.length;) {
    const command = commands[i++], type = command & 7, count = command >>> 3;
    if (type === 7) continue;
    for (let n = 0; n < count; n++) {
      if (type !== 1 && type !== 2) throw new Error('Unsupported vector-tile geometry command.');
      if (i + 1 >= commands.length) throw new Error('Truncated vector-tile geometry.');
      const dx = commands[i++], dy = commands[i++];
      x += (dx >>> 1) ^ -(dx & 1);
      y += (dy >>> 1) ^ -(dy & 1);
      if (type === 1) {
        current = [];
        rings.push(current);
      }
      if (current) current.push(x, y);
    }
  }
  return rings;
}
export function decode(buffer, wantedLayers = new Set(['building'])) {
  const bytes = new Uint8Array(buffer), output = {};
  eachField(bytes, 0, bytes.length, (field, number, layerStart, layerEnd) => {
    if (field !== 3) return;
    const keys = [], values = [], featureRanges = [];
    let layerName = '', extent = 4096;
    eachField(bytes, layerStart, layerEnd, (layerField, layerNumber, from, to) => {
      if (layerField === 1) layerName = td.decode(bytes.subarray(from, to));
      else if (layerField === 2) featureRanges.push([from, to]);
      else if (layerField === 3) keys.push(td.decode(bytes.subarray(from, to)));
      else if (layerField === 4) values.push(readValue(bytes, from, to));
      else if (layerField === 5) extent = layerNumber;
    });
    if (!wantedLayers.has(layerName)) return;
    const features = featureRanges.map(([from, to]) => {
      const feature = { id: null, type: 0, props: {}, parts: [] };
      eachField(bytes, from, to, (featureField, featureNumber, a, b) => {
        if (featureField === 1) feature.id = featureNumber;
        else if (featureField === 2) {
          const packed = { b: bytes, i: a };
          while (packed.i < b) {
            const keyIndex = readVarint(packed), valueIndex = readVarint(packed);
            if (keys[keyIndex] !== undefined && values[valueIndex] !== undefined) {
              feature.props[keys[keyIndex]] = values[valueIndex];
            }
          }
        } else if (featureField === 3) feature.type = featureNumber;
        else if (featureField === 4) {
          const packed = { b: bytes, i: a }, commands = [];
          while (packed.i < b) commands.push(readVarint(packed));
          feature.parts = decodeGeometry(commands);
        }
      });
      return feature;
    });
    output[layerName] = { extent, features };
  });
  return output;
}
