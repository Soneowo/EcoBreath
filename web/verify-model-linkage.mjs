import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const web=path.dirname(fileURLToPath(import.meta.url)),require=createRequire(import.meta.url);
const output=await build({stdin:{contents:`
export {visualStore} from './src/visual-engine/core/VisualState';
export {parsePredictionResult} from './src/model-prediction/validation';
export {availablePollutants} from './src/data/pollutants';
export {createRealityAnchor} from './src/domain/futures';
export {preparePlannerComparison} from './src/visual-engine/practical/PlannerModel';
export {deriveUnknownGrid} from './src/domain/sensing';
export {rank,scoutRecord} from './src/visual-engine/sensing/AirScoutEngine';
export {SCOUT_CONFIG} from './src/visual-engine/sensing/SCOUT_CONFIG';
`,resolveDir:web},platform:'node',bundle:true,write:false,format:'cjs',loader:{'.css':'empty'},plugins:[{name:'raw',setup(b){b.onResolve({filter:/\?raw$/},args=>({path:path.resolve(args.resolveDir,args.path.replace(/\?raw$/,'')),namespace:'raw'}));b.onLoad({filter:/.*/,namespace:'raw'},async args=>({contents:await fs.readFile(args.path,'utf8'),loader:'text'}));}}]});
const mod={exports:{}};
new Function('require','module','exports',output.outputFiles[0].text)(require,mod,mod.exports);
const {visualStore,parsePredictionResult,availablePollutants,createRealityAnchor,preparePlannerComparison,deriveUnknownGrid,rank,scoutRecord,SCOUT_CONFIG}=mod.exports;
const input=JSON.parse(await fs.readFile(path.join(web,'src/model-prediction/bundled-replay.json'),'utf8'));
const accepted=parsePredictionResult(input),channels=['pm25','pm10','so2','no2','o3'];
const checks=[],failures=[];
const check=(name,run)=>{try{run();checks.push(name);}catch(error){failures.push({name,error:error.stack??String(error)});}};
const near=(actual,expected,label)=>assert(Math.abs(actual-expected)<1e-10,`${label}: ${actual} != ${expected}`);
const nativeByKey=new Map(input.forecast.map(point=>[`${point.station_id}:${point.horizon_h}`,point]));
const current=()=>visualStore.getSnapshot();

check('Accepting a validated actual result retains all 24 native sites and automatically applies five in-scope sites at +6h',()=>{
  visualStore.acceptPrediction(input);
  assert.equal(current().prediction.run_id,input.run_id);
  assert.equal(current().prediction.stations.length,24);
  assert.equal(current().prediction.forecast.length,600);
  assert.equal(current().data.stations.length,5);
  assert.deepEqual(current().data.stations.map(site=>site.id),input.stations.filter(site=>site.in_map_scope).map(site=>site.id));
  assert.equal(current().selectedTime,6);
  assert.equal(current().selectedHorizon,6);
  assert.equal(current().data.meta.source_kind,'MODEL');
  assert.equal(current().data.meta.run_id,input.run_id);
  assert.equal(current().demoChannels,false);
  assert.equal(visualStore.getFrame().metadata.isMock,false);
  assert.deepEqual(new Set(availablePollutants(current().data)),new Set(channels));
});

for(const pollutant of channels){
  check(`World ${pollutant}: every native site agrees with real model endpoints and fractional-time interpolation`,()=>{
    visualStore.setPollutant(pollutant);
    assert.equal(current().selectedPollutant,pollutant);
    for(const hour of [0,1,6,12,24,.75,6.5,23.875]){
      visualStore.setTime(hour);
      const frame=visualStore.getFrame();
      assert.equal(frame.pollutant,pollutant);
      assert.equal(frame.horizon,hour);
      assert.equal(Date.parse(frame.timestamp),Date.parse(input.input.history_end)+hour*3_600_000);
      const values=[];
      for(const site of frame.stations){
        const low=nativeByKey.get(`${site.stationId}:${Math.floor(hour)}`).pollutants[pollutant];
        const high=nativeByKey.get(`${site.stationId}:${Math.ceil(hour)}`).pollutants[pollutant];
        const expected=low+(high-low)*(hour-Math.floor(hour));
        near(site.value,expected,`${pollutant}/${site.stationId}/h${hour}`);
        near(site.predicted,expected,'Predicted value');
        assert.equal(site.observed,null);
        values.push(expected);
      }
      near(frame.field.min,Math.min(...values),'Map minimum');
      near(frame.field.max,Math.max(...values),'Map maximum');
      near(frame.field.mean,values.reduce((a,b)=>a+b,0)/values.length,'Map mean');
      assert(frame.field.method.includes(pollutant==='pm25'?'PM2.5':pollutant==='pm10'?'PM10':pollutant==='so2'?'SO₂':pollutant==='no2'?'NO₂':'O₃'));
    }
  });
}

check('Five-channel model linkage does not fabricate weather, attribution, decomposition, calibrated intervals or CO',()=>{
  assert.deepEqual(current().data.explanations,[]);
  assert.equal(current().data.meta.uncertainty_kind,'none');
  assert(!('co' in current().data.meta.pollutant_units));
  assert(current().data.forecast.every(point=>!('co' in point.pollutants)));
  const frame=visualStore.getFrame();
  assert(frame.metadata.evidence.includes('MODEL FORECAST'));
  assert(!frame.metadata.evidence.includes('DEMO'));
  assert(!frame.metadata.evidence.includes('ILLUSTRATIVE'));
  for(const site of frame.stations){
    for(const key of ['windSpeed','windDirection','temperature','humidity','globalComponent','localComponent','informationValue'])assert.equal(site[key],null,key);
    assert.deepEqual(site.weights,{});
  }
  for(const key of ['wind','temperature','humidity','information','globalLocal','calibratedUncertainty'])assert(frame.metadata.missingChannels.includes(key),key);
  const before=current().selectedPollutant;
  visualStore.setPollutant('co');
  assert.equal(current().selectedPollutant,before,'Removed CO must not alter the selected channel');
});

check('Sensing uses the native model reference network with MODEL provenance and no fabricated install candidates',()=>{
  const experiment=current().sensing,frame=visualStore.getFrame();
  assert.equal(experiment.source,'MODEL');
  assert.deepEqual(experiment.seedIds,current().data.stations.map(site=>site.id));
  assert(experiment.sites.every(site=>site.source==='MODEL'&&site.role==='reference_station'&&site.installed===false&&site.deployable===false));
  assert.equal(rank(frame,experiment).length,0);
  const grid=deriveUnknownGrid(experiment);assert.equal(grid.length,13*18);
  assert(grid.every(cell=>cell.source==='MODEL'&&Number.isFinite(cell.nearestKm)&&cell.nearestKm>=0));
  const record=scoutRecord(frame,experiment,SCOUT_CONFIG);assert.equal(record.experimentSource,'MODEL');assert.equal(record.actualInstallations,0);assert.equal(record.forecastUpdated,false);
});

check('Map-site selection and prediction-site selection synchronize; outside-map native sites never move the global map',()=>{
  const [first,second]=current().data.stations;
  visualStore.setStation(second.id);
  assert.equal(current().selectedStation,second.id);
  assert.equal(current().predictionStationId,second.id);
  visualStore.setPredictionStation(first.id);
  assert.equal(current().selectedStation,first.id);
  assert.equal(current().predictionStationId,first.id);
  const outside=input.stations.find(site=>!site.in_map_scope);
  assert(outside,'The fixture must include native sites outside the small study map');
  visualStore.setPredictionStation(outside.id);
  assert.equal(current().predictionStationId,outside.id);
  assert.equal(current().selectedStation,first.id);
  assert.equal(visualStore.getFrame().selected.stationId,first.id);
  visualStore.setPredictionStation('not-a-model-site');
  assert.equal(current().predictionStationId,outside.id);
  visualStore.setStation(second.id);
  assert.equal(current().predictionStationId,second.id);
});

check('Resetting the browsing controls preserves MODEL data, complete prediction, signed raw outputs and the run identity',()=>{
  const beforeData=current().data,beforePrediction=current().prediction;
  assert(input.forecast.some(point=>Object.values(point.raw_pollutants).some(value=>value<0)),'The actual signed output fixture must contain a negative prediction');
  visualStore.setPollutant('no2');
  visualStore.setTime(19.5);
  visualStore.resetBrowse();
  assert.strictEqual(current().data,beforeData);
  assert.strictEqual(current().prediction,beforePrediction);
  assert.equal(current().prediction.run_id,input.run_id);
  assert.equal(current().data.meta.source_kind,'MODEL');
  assert.equal(current().selectedTime,6);
  assert.equal(current().selectedPollutant,'pm25');
  assert.deepEqual(current().prediction.forecast,input.forecast);
  for(const point of input.forecast){
    for(const id of channels)assert.equal(point.pollutants[id],Math.max(0,point.raw_pollutants[id]));
  }
});

check('A new accepted prediction invalidates old activity branches, pins and selection without discarding the native full result',()=>{
  const state=current(),plan={...state.selectedScenario,startTime:new Date(Date.parse(state.data.meta.forecast_start)+10*3_600_000).toISOString()};
  const anchor=createRealityAnchor(state.data,plan,state.stressPercent,state.data.meta.forecast_start);
  visualStore.patch({selectedScenario:plan,futureBranches:[anchor],selectedFuture:anchor,pinnedFutureIds:[anchor.id],futureBatchIds:[anchor.id],futureForkSerial:4});
  const next=structuredClone(input);
  next.run_id=`${input.run_id}-next`;
  next.map_dataset.meta.run_id=next.run_id;
  visualStore.acceptPrediction(next);
  assert.equal(current().prediction.run_id,next.run_id);
  assert.equal(current().data.meta.run_id,next.run_id);
  assert.deepEqual(current().futureBranches,[]);
  assert.deepEqual(current().pinnedFutureIds,[]);
  assert.deepEqual(current().futureBatchIds,[]);
  assert.equal(current().selectedFuture,null);
  assert.equal(current().futureForkSerial,0);
  assert.deepEqual(current().prediction.forecast,next.forecast);
});

check('Malformed accepted results cannot partially replace the current linked state',()=>{
  const before=current();
  const broken=structuredClone(input);
  broken.forecast[0].pollutants.pm25+=1;
  assert.throws(()=>visualStore.acceptPrediction(broken));
  assert.strictEqual(current(),before);
});

check('Historical replay reality anchors use the replay origin rather than the present execution clock',()=>{
  const state=current();
  assert.equal(state.data.meta.input_mode,'historical_replay');
  const plan={...state.selectedScenario,startTime:new Date(Date.parse(state.data.meta.forecast_start)+10*3_600_000).toISOString()};
  const anchor=createRealityAnchor(state.data,plan,state.stressPercent);
  assert.equal(Date.parse(anchor.constraints.decisionTime),Date.parse(state.data.meta.forecast_start));
  assert.equal(anchor.sourceKind,'MODEL');
  assert.equal(anchor.datasetVersion.modelVersion,input.model.version);
});

check('Historical replay activity comparison works against the same model map instead of rejecting all 2022 plans as past',()=>{
  const state=current(),plan={...state.selectedScenario,startTime:new Date(Date.parse(state.data.meta.forecast_start)+10*3_600_000).toISOString()};
  const prepared=preparePlannerComparison(state,plan,{maxDistanceKm:5,maxShiftHours:3,lock:'none'});
  assert.equal(Date.parse(prepared.result.constraints.decisionTime),Date.parse(state.data.meta.forecast_start));
  assert(prepared.result.counts.eligible>0,'The real model map must provide at least one complete feasible alternative');
  assert(prepared.result.branches.every(branch=>branch.sourceKind==='MODEL'&&branch.datasetVersion.modelVersion===input.model.version));
});

const report={status:failures.length?'failed':'passed',source:'src/model-prediction/bundled-replay.json',run_id:input.run_id,checkpoint_sha256:input.model.checkpoint_sha256,station_count:accepted.stations.length,map_station_count:accepted.map_dataset.stations.length,channels,checked_hours:[0,1,6,12,24,.75,6.5,23.875],checks,failures,scope:'Shared store, numerical frames, selection, provenance and historical activity planning.'};
console.log(JSON.stringify(report,null,2));
if(failures.length)process.exitCode=1;
