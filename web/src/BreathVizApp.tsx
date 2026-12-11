import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ArrowUpRight, BarChart3, CalendarDays, ClipboardList, Cpu, Database, Download, GitBranch, Leaf, MapPinned, Radar, Settings2, X } from 'lucide-react';
import ImagerySettings, { readImageryConfig, saveImageryConfig, type ImageryConfig } from './components/ImagerySettings';
import { useVisualEngine } from './visual-engine/core/VisualState';
import EvidenceBadge from './visual-engine/core/EvidenceBadge';
import GlobalTimeController from './visual-engine/ui/GlobalTimeController';
import type { VisualMode, VisualPage } from './visual-engine/types/visual.types';
import './visual-engine/ui/breathviz.css';
import ExploreSpace from './visual-engine/ui/ExploreSpace';
import AirSightPanel from './visual-engine/ar/AirSightPanel';
import AirSoundControls from './visual-engine/sound/AirSoundControls';
import WorldMap from './visual-engine/ui/WorldMap';
import AirDNA from './visual-engine/dna/AirDNA';
import TerrainPanel from './visual-engine/terrain/TerrainPanel';
import type AirTerrain from './visual-engine/terrain/AirTerrain';
import GlobalLocalPanel from './visual-engine/global-local/GlobalLocalPanel';
import FutureForkTheatre from './visual-engine/futures/FutureForkTheatre';
import UncertaintyPanel from './visual-engine/uncertainty/UncertaintyPanel';
import SenseLab from './visual-engine/sensing/SenseLab';
import WorldSensingPanel from './visual-engine/ui/WorldSensing';
import NetworkPanel from './visual-engine/network/NetworkPanel';
import EngineDiagnostics from './visual-engine/ui/EngineDiagnostics';
import { useVisualRuntime } from './visual-engine/core/VisualRuntime';
import { activeLayers } from './visual-engine/core/LayerManager';
import PracticalPlanner from './visual-engine/practical/PracticalPlanner';
import PracticalSensingPlan from './visual-engine/practical/PracticalSensingPlan';
import FieldNotebook from './visual-engine/practical/FieldNotebook';
import PollutantSnapshot from './visual-engine/practical/PollutantSnapshot';
import { availablePollutants, getPollutant, POLLUTANTS, type PollutantId } from './data/pollutants';
import { datasetCsv } from './data/pollutant-exports';
import ModelPrediction from './model-prediction/ModelPrediction';
import './visual-engine/practical/practical-shell.css';
import './visual-engine/ui/model-unified.css';
import { EcoBreathMark } from './components/EcoBreathMark';
import { SlidingSelection } from './components/InteractionPrimitives';
import './components/ecobreath-interactions.css';

const pages: { id: VisualPage; label: string; en: string; icon: typeof Activity }[] = [
  { id: 'prediction', label: '模型预测', en: 'PREDICTION', icon: Cpu },
  { id: 'world', label: '呼吸世界', en: 'WORLD', icon: Activity },
  { id: 'futures', label: '活动规划', en: 'PLANNING', icon: CalendarDays },
  { id: 'explore', label: '站点分析', en: 'ANALYSIS', icon: BarChart3 },
  { id: 'sense', label: '布点规划', en: 'SENSING', icon: Radar },
  { id: 'airsight', label: '现场记录', en: 'FIELD NOTES', icon: ClipboardList },
];
const modes: { id: VisualMode; label: string; en: string }[] = [
  { id: 'breath', label: '呼吸场', en: 'BREATH' },
  { id: 'dna', label: '空气指纹', en: 'DNA' },
  { id: 'uncertainty', label: '压力雾', en: 'UNCERTAINTY' },
  { id: 'global-local', label: '背景与局地', en: 'GLOBAL / LOCAL' },
  { id: 'network', label: '信息神经网', en: 'NETWORK' },
  { id: 'sensing', label: '感知星座', en: 'SENSING' },
  { id: 'terrain', label: '空气地形', en: 'TERRAIN' },
];
const descriptions: Partial<Record<VisualPage, string>> = {
  prediction: '调用本机 DeST-Former 权重，查看真实模型输出，并保留输入与模型依据。',
  futures: '填写活动地点与时段，比较可调整的安排，并保存选择依据。',
  explore: '对比站点曲线、峰值和逐时数据，导出可复核的数据清单。',
  sense: '在预算内拟定补点草案，记录供电、通信与安装条件的核查进度。',
  airsight: '手工记录现场所见，保留地点、记录时间和引用的数据来源。',
};

export default function BreathVizApp() {
  const { state, frame, store } = useVisualEngine();
  const settings = useRef<HTMLDialogElement>(null);
  const runtime = useVisualRuntime();
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'instant' }); }, [state.page]);
  const [exploreTab, setExploreTab] = useState<'analysis' | 'time' | 'micro'>('analysis');
  const analysisPollutant=state.selectedPollutant;
  const pollutants = useMemo(() => availablePollutants(state.data), [state.data]);
  const [planningView, setPlanningView] = useState<'plan' | 'diagram'>('plan');
  const [fieldView, setFieldView] = useState<'notes' | 'overlay'>('notes');
  const [sensingVisual, setSensingVisual] = useState(false);
  const [inspect, setInspect] = useState(false);
  const [drawerCollapsed, setDrawerCollapsed] = useState(false);
  const [stageFocus, setStageFocus] = useState(false);
  const drawerClose = useRef<HTMLButtonElement>(null), drawerOpen = useRef<HTMLButtonElement>(null);
  const previousCollapsed = useRef(false);
  useEffect(() => {
    if (previousCollapsed.current !== drawerCollapsed) {
      (drawerCollapsed ? drawerOpen : drawerClose).current?.focus();
      previousCollapsed.current = drawerCollapsed;
    }
  }, [drawerCollapsed]);
  const [density, setDensity] = useState<'standard' | 'presentation'>('standard');
  const [terrain, setTerrain] = useState<AirTerrain | null>(null);
  const [microStart, setMicroStart] = useState<'city' | 'particle'>('city');
  const [error, setError] = useState('');
  const [imagery, setImagery] = useState<ImageryConfig | null>(readImageryConfig);
  const [imageryOpen, setImageryOpen] = useState(false);
  useEffect(() => { if (state.page === 'world') setImagery(readImageryConfig()); }, [state.page]);
  const configureImagery = (value: ImageryConfig | null) => { saveImageryConfig(value); setImagery(value); };
  const openImagery = () => { settings.current?.close(); setImageryOpen(true); };
  const go = (page: VisualPage) => store.patch({ page });
  const channel=getPollutant(state.selectedPollutant);
  const pageLabel=(id:VisualPage)=>id==='sense'&&state.data.meta.source_kind==='MODEL'?'监测核查':pages.find(p=>p.id===id)?.label;
  const peak = Math.max(...state.data.forecast.filter(p => p.station_id === state.selectedStation).map(p => p.pollutants[state.selectedPollutant]??0));
  const originText=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(state.data.meta.forecast_start));
  const imported = (text: string) => {
    try { store.load(JSON.parse(text)); setError(''); settings.current?.close(); }
    catch (e) { setError((e as Error).message); }
  };
  const hasDetails = state.visualMode !== 'breath' || inspect;
  const selectedMode = modes.find(mode => mode.id === state.visualMode)!;
  const sourceEvidence = frame.metadata.isMock ? 'DEMO' : frame.metadata.sourceType === 'MODEL' ? 'MODEL FORECAST' : 'REAL DATA';
  const sourceLabel = frame.metadata.isMock ? '模拟数据' : frame.metadata.sourceType === 'MODEL' ? '模型数据' : '观测数据';
  const openAnalysis = (pollutant: PollutantId) => { store.setPollutant(pollutant); setExploreTab('analysis'); go('explore'); settings.current?.close(); };
  const downloadDataset = (format: 'json' | 'csv') => {
    const content = format === 'json' ? JSON.stringify(state.data, null, 2) : datasetCsv(state.data);
    const url = URL.createObjectURL(new Blob([content], { type: format === 'json' ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = `EcoBreath_空气数据_${sourceLabel}.${format}`; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const fullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { setError('当前浏览器不支持全屏；展演模式仍可使用。'); }
  };

  return <div className={'bv-shell ' + (state.reducedMotion ? 'bv-reduced ' : '') + (state.animationPaused ? 'bv-paused' : '')}
    data-density={density} data-visual-page={state.page} data-frame-time={frame.timestamp} data-frame-station={state.selectedStation}
    data-plan-anchor={state.selectedScenario.startTime} data-primary-layer={activeLayers(state).primary}
    data-supporting-layers={activeLayers(state).supporting.join(',')}>
    <a className="bv-skip" href="#bv-main">跳到主要内容</a>
    <header className="bv-header">
      <button className="bv-brand" aria-label="回到呼吸世界" onClick={() => go('world')}>
        <EcoBreathMark width={40} height={40}/><div><strong>EcoBreath</strong><small>未来空气场</small></div>
      </button>
      <SlidingSelection as="nav" value={state.page} reducedMotion={state.reducedMotion || state.animationPaused} aria-label="EcoBreath 功能导航">{pages.map(p =>
        <button key={p.id} className={state.page === p.id ? 'active' : ''} aria-current={state.page === p.id ? 'page' : undefined} onClick={() => go(p.id)}>
          <p.icon size={16} /><span>{pageLabel(p.id)}</span>
        </button>)}
      </SlidingSelection>
      <div className="bv-header-actions">
        <button className="bv-map-service" aria-label="天地图与地图服务设置" onClick={openImagery}><MapPinned size={17} /><span>地图服务</span></button>
        {state.page==='prediction'?<span className="bv-source"><Cpu size={15} />本地预测</span>:<button className="bv-source" aria-label={'数据来源：' + sourceLabel + '，打开数据设置'} onClick={() => settings.current?.showModal()}><Database size={15} />{sourceLabel}</button>}
        <AirSoundControls compact />
        <button className="bv-icon-button" aria-label="引擎与数据设置" onClick={() => settings.current?.showModal()}><Settings2 size={18} /></button>
      </div>
    </header>

    <section className="bv-model-context" aria-label="全局模型联动状态" data-model-linked={!!state.prediction}>
      <div className="bv-model-context-main"><Cpu size={18}/><div><strong>{state.prediction?`DeST-Former · ${state.prediction.input.mode==='historical_replay'?'历史回放':'上传历史预测'}已联动`:state.predictionRestoreState==='loading'?'正在恢复模型预测':'模型结果未载入'}</strong><small>{state.prediction?`预测起点 ${originText} · 所有页面使用同一批结果`:state.predictionRestoreState==='loading'?'本地读取最近结果，完成后自动更新整个工作台':'当前显示示例空气数据；运行或导入模型结果后自动联动'}</small></div></div>
      <div className="bv-model-context-facts">{state.prediction&&<><span><strong>{state.data.stations.length}</strong> 个地图站点 / {state.prediction.stations.length} 个模型站点</span><span>{frame.selected.name} · <strong>{channel.label}</strong> · {state.selectedTime===0?'h0 历史输入':`+${state.selectedTime}h`}</span></>}</div>
      <div className="bv-model-context-action"><span className="bv-context-chip" data-active={!!state.prediction}>{state.prediction?'全局同步':'等待载入'}</span><button className="bv-button" onClick={()=>go(state.page==='prediction'?'world':'prediction')}>{state.page==='prediction'?'查看呼吸世界':'运行 / 查看预测'}<ArrowUpRight size={14}/></button></div>
    </section>

    <main className="bv-content" id="bv-main" tabIndex={-1}>
      <section hidden={state.page !== 'world'} inert={state.page !== 'world'} className="bv-world" data-stage-focus={stageFocus} data-details-collapsed={hasDetails && drawerCollapsed} aria-label="城市呼吸世界">
        <div className="bv-world-stage" data-world-mode={state.visualMode}>
          <WorldMap imagery={imagery} onOpenImagery={openImagery} onTerrain={setTerrain} onInspect={() => { setInspect(true); setDrawerCollapsed(false); store.patch({ visualMode: 'dna' }); }} />
        </div>
        <div className="bv-world-top">
          <div className="bv-world-caption"><h1>让空气，成为可读的世界。</h1><p>{frame.metadata.isMock?'长沙 · 天心全域、洋湖与东侧周边':state.data.meta.dataset_label}</p><SlidingSelection value={state.selectedPollutant} reducedMotion={state.reducedMotion || state.animationPaused} className="bv-world-pollutants" role="group" aria-label="呼吸世界污染物">{POLLUTANTS.map(p=><button key={p.id} disabled={!pollutants.includes(p.id)} aria-pressed={state.selectedPollutant===p.id} onClick={()=>store.setPollutant(p.id)}>{p.label}</button>)}</SlidingSelection></div>
          {hasDetails && drawerCollapsed && !stageFocus && <button ref={drawerOpen} className="bv-button bv-drawer-reopen" aria-expanded="false" aria-controls="bv-air-details" onClick={() => setDrawerCollapsed(false)}>展开{selectedMode.label}详情</button>}
          <button className="bv-button bv-stage-focus" aria-pressed={stageFocus} onClick={() => setStageFocus(!stageFocus)}>{stageFocus ? '恢复操作面板' : '专注地图'}</button>
          <div className="bv-world-status" aria-label={'当前 '+channel.label+' ' + frame.selected.value.toFixed(1) + ' 微克每立方米，' + frame.selected.stateLabel}>
            <i className="bv-status-dot" /><span>{channel.label} · {frame.selected.state}<strong>{frame.selected.stateLabel}</strong></span>
            <small>{frame.selected.value.toFixed(0)}<b>µg/m³</b></small>
          </div>
        </div>
        <div className="bv-mode-strip" aria-label="空气世界视觉模式">{modes.map(m =>
          <button key={m.id} aria-label={'视觉模式 ' + m.en} aria-pressed={state.visualMode === m.id}
            className={state.visualMode === m.id ? 'active' : ''}
            onClick={() => { setInspect(false); setDrawerCollapsed(false); store.patch({ visualMode: m.id, ...(m.id === 'uncertainty' ? { uncertaintyMode: 'stress' as const } : {}) }); }}>
            <span>{m.en}</span><small>{m.label}</small>
          </button>)}
        </div>
        {hasDetails ? <>
          <aside hidden={drawerCollapsed} id="bv-air-details" className="bv-world-drawer" aria-label={selectedMode.label + '详情'}>
            <div className="bv-drawer-heading"><span>{selectedMode.label} / 详情</span>
              <button ref={drawerClose} className="bv-drawer-close" aria-label="收起空气详情" aria-expanded={!drawerCollapsed} aria-controls="bv-air-details" onClick={() => setDrawerCollapsed(true)}><X size={18} /></button>
            </div>
            {state.visualMode === 'uncertainty' ? <UncertaintyPanel /> : state.visualMode === 'global-local' ? <GlobalLocalPanel /> :
              state.visualMode === 'network' ? <NetworkPanel compact /> : state.visualMode === 'sensing' ? <WorldSensingPanel /> :
                state.visualMode === 'terrain' ? <TerrainPanel terrain={terrain} /> : <>
                  <AirDNA /><button className="bv-button bv-enter-micro" onClick={() => { setMicroStart('particle'); setExploreTab('micro'); go('explore'); }}>进入空气显微镜 →</button>
                </>}
          </aside>
        </> : <div className="bv-world-detail">
          <h2 className="bv-node-heading">当前空气节点</h2>
          <label>空气节点<select aria-label="全局空气节点" value={state.selectedStation} onChange={e => store.setStation(e.target.value)}>
            {state.data.stations.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select></label>
          <div className="bv-peak"><span>{channel.label} · 24h 峰值</span><strong>{Number.isFinite(peak) ? peak.toFixed(1) : '—'}<small>µg/m³</small></strong></div>
          <PollutantSnapshot onAnalyze={openAnalysis} />
          <button className="bv-button primary" onClick={() => go('futures')}>分叉未来 <GitBranch size={16} /></button>
          <EvidenceBadge kinds={[sourceEvidence, 'INTERPOLATED']} compact />
          <div className="bv-basemap-note"><MapPinned size={17} /><div><strong>城市底图</strong><p>{imagery ? `${imagery.provider === 'tianditu' ? '天地图' : 'MapTiler'} 已配置 · 可在地图上切换影像` : '本地空间地图 · 可接入天地图影像'}</p><button onClick={openImagery}>{imagery ? '管理地图服务' : '连接天地图'} <ArrowUpRight size={14} /></button></div></div>
        </div>}
        <div className="bv-world-bottom">
          <GlobalTimeController />
          <div className="bv-world-note"><Leaf size={16} /><span>{frame.metadata.sourceType === 'MODEL' ? '原模型站点经纬度近似显示 · 坐标基准未核验' : '真实地理 · 假设布设 · 空气数据按来源声明'}<br />{channel.label} 站点插值 · 大小与颜色为视觉编码，非 AQI</span>
            <EvidenceBadge kinds={[sourceEvidence, 'INTERPOLATED']} compact />
          </div>
        </div>
      </section>

      <section hidden={state.page!=='prediction'} inert={state.page!=='prediction'} className="bv-space bv-model-space"><ModelPrediction active={state.page==='prediction'} onApply={()=>go('world')} /></section>
      {state.page !== 'world' && state.page !== 'prediction' &&
        <section className="bv-space" key={state.page}>
          <div className="bv-space-heading">
            <h1>{pageLabel(state.page)}</h1>
            <p>{state.page==='sense'&&state.data.meta.source_kind==='MODEL'?'检查模型站点的预测波动，记录需要复核的曲线和现场条件。':descriptions[state.page]}</p>
          </div>
          {state.page==='futures'&&<div className="bv-page-source"><Database size={14}/><span>{sourceLabel} · {originText} 起；活动负荷使用本批次 PM2.5，独立于浏览污染物</span></div>}
          {state.page === 'futures' ? <><nav className="pr-page-tabs" aria-label="活动规划视图"><button aria-pressed={planningView === 'plan'} onClick={() => setPlanningView('plan')}>填写计划与比较</button><button aria-pressed={planningView === 'diagram'} onClick={() => setPlanningView('diagram')}>方案关系可视化</button></nav>{planningView === 'plan' ? <PracticalPlanner /> : <FutureForkTheatre onOpenWorkbench={() => setPlanningView('plan')} />}</> :
            state.page === 'sense' ? <><PracticalSensingPlan />{state.data.meta.source_kind==='DEMO'&&<details className="pr-advanced-view" open={sensingVisual} onToggle={event => setSensingVisual(event.currentTarget.open)}><summary>查看模拟覆盖图与评分参数</summary>{sensingVisual && <SenseLab />}</details>}</> :
              state.page === 'explore' ? <ExploreSpace tab={exploreTab} initialPollutant={analysisPollutant} initialMicroDepth={microStart} onTab={tab => { setMicroStart('city'); setExploreTab(tab); }} /> :
                <><nav className="pr-page-tabs" aria-label="现场记录视图"><button aria-pressed={fieldView === 'notes'} onClick={() => setFieldView('notes')}>人工现场记录</button><button aria-pressed={fieldView === 'overlay'} onClick={() => setFieldView('overlay')}>辅助演示叠加</button></nav>{fieldView === 'notes' ? <FieldNotebook /> : <AirSightPanel />}</>}
          <GlobalTimeController />
        </section>}

    </main>

    <dialog ref={settings} className="bv-dialog" aria-label="BreathViz 数据与设置">
      <div className="bv-dialog-head"><span>数据与显示设置</span><button aria-label="关闭引擎设置" onClick={() => settings.current?.close()}><X size={20} /></button></div>
      <h2>数据来源与显示</h2>
      <EvidenceBadge kinds={frame.metadata.evidence} />
      <section className="bv-source-summary"><h3>{sourceLabel} · {state.data.stations.length} 个空气节点</h3>
        <p>已接入 {pollutants.map(id => getPollutant(id).label).join('、')}，覆盖 +0…24h 的 25 个逐小时点。</p>
        <p>{frame.metadata.isMock ? '空气浓度由固定规则生成，用于作品展示；不属于真实监测或模型预测结果。地图地理与空气数据来源分别管理。' : state.data.meta.source_details}</p>
        <p>地图呼吸场按当前污染物显示；活动负荷使用 PM2.5。五项浓度可在站点分析中分别对比。</p>
        <div className="bv-pollutant-coverage">{POLLUTANTS.map(p => <span key={p.id}>{p.label} · {pollutants.includes(p.id) ? p.unit : '未接入'}</span>)}</div>
        <div className="bv-density-options"><button className="bv-button" onClick={() => downloadDataset('json')}><Download size={16} />导出完整 JSON</button><button className="bv-button" onClick={() => downloadDataset('csv')}><Download size={16} />导出全量 CSV</button></div>
        <button className="bv-button" onClick={() => openAnalysis('pm25')}>打开五项站点分析 <ArrowUpRight size={16} /></button>
      </section>
      <div className="bv-setting-label"><strong>地图服务</strong><p>天地图影像直接叠加到呼吸世界。空气数据来源保持独立声明。</p><button className="bv-button" onClick={openImagery}><MapPinned size={16} />天地图与影像接入</button></div>
      <div className="bv-setting-label">界面密度
        <div className="bv-density-options" role="group" aria-label="界面密度">
          <button className="bv-button" aria-pressed={density === 'standard'} onClick={() => setDensity('standard')}>Standard · 标准</button>
          <button className="bv-button" aria-pressed={density === 'presentation'} onClick={() => setDensity('presentation')}>Presentation · 展演</button>
        </div>
        <p>展演模式放大标题与关键数字，所有功能和数据共享。</p>
        <button className="bv-button" onClick={() => { void fullscreen(); }}>切换全屏展示</button>
      </div>
      <label className="bv-switch"><span>减少动态<small>保留数据，停止持续呼吸和世界移动。</small></span>
        <input aria-label="BreathViz 减少动态" type="checkbox" checked={state.reducedMotion} onChange={e => runtime?.setReducedOverride(e.target.checked)} />
      </label>
      <label className="bv-switch"><span>辅助模拟通道<small>气象、均值分解与历史回放；仅用于模拟数据。</small></span>
        <input type="checkbox" aria-label="示例补充通道" disabled={state.data.meta.source_kind !== 'DEMO'} checked={state.demoChannels} onChange={e => store.patch({ demoChannels: e.target.checked })} />
      </label>
      <button className="bv-button" onClick={() => runtime?.setReducedOverride(null)}>跟随系统动态设置</button>
      <EngineDiagnostics />
      <label className="bv-setting-label">统一数据导入<input type="file" accept="application/json,.json" aria-label="导入统一空气数据"
        onChange={e => { const f = e.target.files?.[0]; if (f) { if (f.size > 8 * 1024 * 1024) { setError('数据文件应小于8 MB'); return; } void f.text().then(imported).catch(() => setError('无法读取数据文件，请重新选择。')); } }} />
      </label>
      {error && <p role="alert" className="bv-error">{error}</p>}
      <div className="bv-dialog-actions"><button className="bv-button primary" onClick={() => settings.current?.close()}>回到当前世界</button></div>
    </dialog>
    {imageryOpen && <ImagerySettings value={imagery} onChange={configureImagery} onClose={() => setImageryOpen(false)} />}
  </div>;
}
