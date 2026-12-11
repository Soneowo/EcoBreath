import TimeTunnelPanel from '../time/TimeTunnelPanel';
import MicroscopyPanel from '../microscope/MicroscopyPanel';
import { useVisualEngine } from '../core/VisualState';
import StationAnalysis from '../practical/StationAnalysis';
import type { PollutantId } from '../../data/pollutants';

export default function ExploreSpace({tab,onTab,initialMicroDepth='city',initialPollutant='pm25'}:{tab:'analysis'|'time'|'micro';onTab:(tab:'analysis'|'time'|'micro')=>void;initialMicroDepth?:'city'|'particle';initialPollutant?:PollutantId}){
 const {store}=useVisualEngine();
 return <div className="bv-explore-space"><nav className="pr-page-tabs" aria-label="站点分析工具"><button aria-pressed={tab==='analysis'} aria-controls="bv-station-analysis" onClick={()=>onTab('analysis')}>站点对比与清单</button><button aria-pressed={tab==='time'} aria-controls="bv-time-explorer" onClick={()=>onTab('time')}>辅助时间回放</button><button aria-pressed={tab==='micro'} aria-controls="bv-micro-explorer" onClick={()=>onTab('micro')}>辅助数据显微</button></nav>{tab==='analysis'?<div id="bv-station-analysis"><StationAnalysis key={initialPollutant} initialPollutant={initialPollutant} /></div>:tab==='time'?<div id="bv-time-explorer"><TimeTunnelPanel onFork={()=>store.patch({page:'futures'})}/></div>:<div id="bv-micro-explorer"><MicroscopyPanel key={initialMicroDepth} initialDepth={initialMicroDepth} onReturnToCity={()=>store.patch({page:'world',visualMode:'dna'})}/></div>}</div>;
}
