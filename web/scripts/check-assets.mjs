import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';

const data = new URL('../src/data/', import.meta.url);
const read = name => readFile(new URL(name, data), 'utf8');
const sha = buf => createHash('sha256').update(buf).digest('hex');
const [manifestText, packed, replayText] = await Promise.all([
  read('geography-packed-manifest.json'),
  read('tianxin-geography.json.gz.base64'),
  read('../model-prediction/bundled-replay.json'),
]);
const manifest = JSON.parse(manifestText);
const compressed = Buffer.from(packed.trim(), 'base64');
assert.equal(sha(compressed), manifest.compressedSha256, 'Unexpected map archive hash');
const geo = gunzipSync(compressed);
assert.equal(sha(geo), manifest.sourceSha256, 'Unexpected map data hash');
assert.equal(geo.length, manifest.sourceBytes);
const collection = JSON.parse(geo);
assert.equal(collection.type, 'FeatureCollection');
assert.equal(collection.features.length, manifest.features);
if (process.argv.includes('--unpack')) {
  const dest = new URL('tianxin-geography.json', data);
  try {
    await writeFile(dest, geo, { flag: 'wx' });
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    assert.equal(sha(await readFile(dest)), manifest.sourceSha256,
      'An edited map already exists. Save it elsewhere before unpacking.');
  }
}
const replay = JSON.parse(replayText);
assert.equal(replay.schema, 'ecobreath-destformer-result/1.0');
assert.equal(replay.input.mode, 'historical_replay');
assert.equal(replay.stations.length, 24);
const sites = replay.stations.filter(s => s.in_map_scope);
assert.equal(sites.length, 5);
const readings = new Map(replay.forecast.map(row => [row.station_id + '/' + row.horizon_h, row]));
const mapReadings = new Map(replay.map_dataset.forecast.map(row => [row.station_id + '/' + row.horizon_h, row]));
assert.equal(readings.size, 24 * 25);
assert.equal(mapReadings.size, 5 * 25);
let count = 0;
for (const {id} of sites) {
  for (let h = 0; h <= 24; h++) {
    const key = id + '/' + h;
    const full = readings.get(key);
    const mapped = mapReadings.get(key);
    assert.equal(mapped.timestamp, full.timestamp, key);
    assert.deepEqual(mapped.pollutants, full.pollutants, key);
    for (const col of ['pm25','pm10','so2','no2','o3']) {
      assert.ok(Number.isFinite(full.pollutants[col]), key + '/' + col);
      if (h > 0) count++;
    }
  }
}
assert.equal(count, 600);
console.log('Verified ' + manifest.features + ' geographic features and ' + count + ' linked forecast readings.');
