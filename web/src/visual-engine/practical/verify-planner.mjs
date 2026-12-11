import assert from 'node:assert/strict';
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(directory, '../../..');
const bundle = await build({ stdin: { contents: "export * from './src/visual-engine/practical/PlannerModel'; export {visualStore} from './src/visual-engine/core/VisualState'; export {evaluateScenario} from './src/data/scenario';", resolveDir: web, sourcefile: 'practical-planner-check.ts' }, bundle: true, write: false, platform: 'node', format: 'esm', target: 'es2022' });
const api = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const initial = structuredClone(api.visualStore.getSnapshot());
const constraints = { maxDistanceKm: 5, maxShiftHours: 3, lock: 'none' };
const checks = [];
const pass = name => checks.push({ name, passed: true });

const thirty = api.plannerStartHours(initial.data, 30), twoHours = api.plannerStartHours(initial.data, 120);
assert.equal(thirty[0], 0); assert.equal(thirty.at(-1), 23.5); assert.equal(twoHours.at(-1), 22);
const exact = new Date(Date.parse(initial.data.meta.forecast_start) + 8.25 * 3_600_000).toISOString();
assert(api.plannerStartHours(initial.data, 60, exact).includes(8.25));
assert(!api.plannerStartHours(initial.data, 120, new Date(Date.parse(initial.data.meta.forecast_start) + 23 * 3_600_000).toISOString()).includes(23));
pass('Start options retain exact fractional plans and never include an overrun duration');

const before = JSON.stringify(initial);
const prepared = api.preparePlannerComparison(initial, initial.selectedScenario, constraints);
assert.equal(JSON.stringify(initial), before);
assert.equal('selectedTime' in prepared.patch, false); assert.equal('selectedStation' in prepared.patch, false);
assert.deepEqual(prepared.lanes.map(lane => lane.branch.evaluation.relativeLoad), [162.75, 111.75, 92.25]);
for (const lane of prepared.lanes) assert.deepEqual(lane.branch.evaluation, api.evaluateScenario(initial.data, lane.branch.evaluation.input));
pass('Atomic planning uses exact existing-engine evaluations and never patches browse location or time');

const invalid = { ...initial.selectedScenario, startTime: initial.data.meta.forecast_end };
assert.throws(() => api.preparePlannerComparison(initial, invalid, constraints), /覆盖/);
assert.equal(JSON.stringify(initial), before);
pass('Rejected duration leaves the old plan, PIN, selection and dataset unchanged');

const established = { ...initial, ...prepared.patch };
const timeBranch = prepared.lanes[1].branch;
established.pinnedFutureIds = [timeBranch.id]; established.selectedFuture = timeBranch;
established.selectedTime = -2.5; established.selectedStation = 'S27';
const repeated = api.preparePlannerComparison(established, established.selectedScenario, { ...constraints, maxShiftHours: 1 });
assert(repeated.patch.pinnedFutureIds.includes(timeBranch.id));
assert(repeated.patch.futureBranches.some(branch => branch.id === timeBranch.id));
assert.equal('selectedTime' in repeated.patch, false);
pass('Repeating the same plan retains pinned evidence even when the browse clock is historical');

const changed = { ...established.selectedScenario, startTime: exact };
const altered = api.preparePlannerComparison(established, changed, constraints);
assert.deepEqual(altered.patch.pinnedFutureIds, []); assert.equal(altered.patch.selectedFuture, null);
assert.equal(Date.parse(altered.patch.selectedScenario.startTime), Date.parse(exact));
pass('Only an explicitly committed changed plan clears old anchors; fractional starts are not rounded');

const none = api.preparePlannerComparison(initial, initial.selectedScenario, { ...constraints, maxDistanceKm: 0, maxShiftHours: 0 });
assert(none.lanes[0].branch); assert.equal(none.lanes[1].branch, null); assert.equal(none.lanes[2].branch, null);
pass('No qualifying alternative stays empty instead of duplicating the original');

const site = initial.data.stations.find(candidate => !candidate.supported_activities.includes(initial.selectedScenario.activityId));
if (site) {
  const switched = api.plannerDraftAtSite(initial.data, initial.selectedScenario, site.id);
  assert(site.supported_activities.includes(switched.activityId)); assert.equal(switched.stationId, site.id);
}
assert.throws(() => api.plannerDraftAtSite(initial.data, initial.selectedScenario, 'not-a-node'), /当前数据/);
pass('Changing location admits only activities explicitly supported by that node');

const summary = api.plannerSummary(established);
assert.equal(summary.source_kind, 'DEMO'); assert.equal(summary.selected_id, timeBranch.id);
assert.equal(summary.comparisons.length, 3); assert.deepEqual(summary.pinned_ids, [timeBranch.id]);
assert(summary.boundaries.some(boundary => boundary.includes('不生成路径')));
const malicious = structuredClone(established);
malicious.data.stations.find(station => station.id === initial.selectedScenario.stationId).name = '=2+2';
const csv = api.plannerCsv(malicious);
assert(csv.startsWith('\uFEFF')); assert(csv.includes("'=2+2")); assert(csv.includes('DEMO'));
assert(csv.includes('162.75')); assert(csv.includes('-51'));
assert.equal(JSON.stringify(initial), before);
pass('JSON/CSV retain source, full intervals, selection, PIN and boundaries; CSV text formulas are escaped');

console.log(JSON.stringify({ status: 'passed', checks, limits: ['Pure model verification; layout, form focus and actual user-triggered downloads require the browser review.'] }, null, 2));
