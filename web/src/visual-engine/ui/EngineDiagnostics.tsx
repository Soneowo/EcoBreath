import { useState } from 'react';
import { Download, Gauge, X } from 'lucide-react';
import { download } from '../../features/export';
import { useVisualRuntime, useVisualTelemetry } from '../core/VisualRuntime';
import './engine-diagnostics.css';

const timing = (value: number | undefined, samples: number) => samples && value !== undefined ? value.toFixed(1) : '—';

export default function EngineDiagnostics({ initiallyOpen = false, inline = false }: { initiallyOpen?: boolean; inline?: boolean }) {
  const runtime = useVisualRuntime();
  const metrics = useVisualTelemetry();
  const [open, setOpen] = useState(initiallyOpen);
  const samples = metrics?.samples ?? 0;
  return <aside className={`bv-diagnostics ${open ? 'open' : ''} ${inline ? 'inline' : ''}`} aria-label="可视引擎运行诊断"
    data-engine-raf={metrics?.activeRaf ?? 0} data-engine-scene={metrics?.scene ?? ''}
    data-engine-frames={metrics?.renderedFrames ?? 0} data-engine-quality={metrics?.tier ?? 'initializing'}
    data-engine-cadence={metrics?.fps.toFixed(2) ?? '0'} data-engine-cpu-p95={metrics?.cpuP95.toFixed(2) ?? '0'}>
    <button className="bv-diagnostics-toggle" aria-expanded={open} onClick={() => setOpen(!open)}><Gauge size={13}/><span>运行诊断</span><small>{metrics?.tier ?? 'INIT'}</small>{open && <X size={12}/>}</button>
    {open && <div className="bv-diagnostics-panel">
      <div className="bv-diagnostics-heading"><span>BREATHVIZ / APPLICATION TELEMETRY</span><strong>{metrics?.scene || '暂无活动场景'}</strong></div>
      <dl>
        <div><dt>引擎 RAF</dt><dd>{metrics?.activeRaf ?? 0}<small>已排程</small></dd></div>
        <div><dt>累计渲染</dt><dd>{metrics?.renderedFrames ?? 0}<small>帧</small></dd></div>
        <div><dt>回调节奏</dt><dd>{timing(metrics?.fps, samples)}<small>fps</small></dd></div>
        <div><dt>间隔 P95</dt><dd>{timing(metrics?.frameP95, samples)}<small>ms</small></dd></div>
        <div><dt>CPU P95</dt><dd>{timing(metrics?.cpuP95, samples)}<small>ms</small></dd></div>
        <div><dt>有效样本</dt><dd>{samples}<small>/{metrics?.seconds.toFixed(1) ?? '0'}s</small></dd></div>
      </dl>
      <p className="bv-diagnostics-state">{metrics?.hidden ? '标签页隐藏 · 动画暂停' : metrics?.paused ? '用户暂停 · 更新时静态渲染' : metrics?.reduced ? '减少动态 · 更新时静态渲染' : '活动场景使用统一时钟'}</p>
      <div className="bv-diagnostics-budget"><span>实际档位 <b>{metrics?.tier ?? '初始化'}</b></span><span>粒子预算 <b>{metrics?.budget.particles ?? '—'}</b></span><span>场分辨率 <b>{metrics?.budget.fieldResolution ?? '—'}</b></span><span>地形网格 <b>{metrics?.budget.terrainMesh ?? '—'}</b></span><span>像素比 <b>{metrics?.budget.pixelRatio.toFixed(1) ?? '—'}</b></span><span>已注册场景 <b>{metrics?.registeredScenes ?? 0}</b></span></div>
      <p className="bv-diagnostics-boundary">回调节奏与 CPU 提交耗时来自当前引擎；不代表 GPU 耗时、地图内部帧率或屏幕呈现帧率。粒子数显示预算上限。</p>
      <button className="bv-diagnostics-export" disabled={!runtime} onClick={() => {
        if (!runtime) return;
        download(new Blob([JSON.stringify(runtime.getSampleReport(), null, 2)], { type: 'application/json' }), 'EcoBreath_BreathViz_运行采样.json');
      }}><Download size={12}/>导出实际运行采样</button>
    </div>}
  </aside>;
}
