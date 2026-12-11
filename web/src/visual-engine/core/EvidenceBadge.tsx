import { useRef } from 'react';
import { Info, X } from 'lucide-react';
import type { EvidenceKind } from '../types/visual.types';
import './presentation-labels.css';

export const EVIDENCE_MEANING:Record<EvidenceKind,{label:string;meaning:string}>={
  'REAL DATA':{label:'真实资料',meaning:'来源明确的原始观测或地理资料。该标签须对应实际字段；地图建筑高度仍可能为示意。'},
  'MODEL FORECAST':{label:'模型预测',meaning:'用户导入的模型输出，按声明展示；来源标签不等于模型已通过准确率或概率校准验证。'},
  DEMO:{label:'模拟数据',meaning:'用于展示的离线模拟数据。60个节点为假设布设，没有宣称真实监测设备安装。'},
  INTERPOLATED:{label:'插值场',meaning:'由站点浓度作距离加权的连续编码，不是真实网格预测；站点之间的细节未经现场验证。'},
  SIMULATED:{label:'模拟实验',meaning:'候选传感器与历史回放等原型实验，不能当作已部署设备或真实历史事件。'},
  ILLUSTRATIVE:{label:'示意通道',meaning:'集中演示 Adapter 提供的气象、均值/残差或信息窗口示例。没有声称它是实际风场、研究模型分解或已验证时滞。'},
  'STRESS TEST':{label:'压力情境',meaning:'用户指定的正负扰动实验。通过情境数不是真实概率、置信度或预测区间。'},
  'VISUAL METAPHOR':{label:'视觉隐喻',meaning:'数据转译为粒子、声音、地形或摄像头叠加；不是 CFD、真实颗粒轨迹、三维污染云或精确空间重建。'},
};
export default function EvidenceBadge({kinds,compact=false}:{kinds:EvidenceKind[];compact?:boolean}){
 const dialog=useRef<HTMLDialogElement>(null);
 const uniqueKinds=[...new Set(kinds)];
 const visibleKinds=compact?uniqueKinds.filter(kind=>kind!=='DEMO'):uniqueKinds;
 // The persistent data-source entry carries the simulated-data disclosure.
 // Keep every original evidence kind in the detail panel and machine metadata.
 if(!visibleKinds.length)return <span hidden aria-hidden="true" data-evidence-kinds={uniqueKinds.join('|')} />;
 return <><div className={`bv-evidence bv-evidence--quiet ${compact?'compact':''}`} data-evidence-kinds={uniqueKinds.join('|')}>{visibleKinds.map(kind=><button key={kind} type="button" data-evidence={kind} aria-label={`解释证据 ${kind}`} title={EVIDENCE_MEANING[kind].label} onClick={()=>dialog.current?.showModal()}>{EVIDENCE_MEANING[kind].label}<Info size={12}/></button>)}</div><dialog ref={dialog} className="bv-dialog bv-evidence-dialog" aria-label="证据与科学边界"><div className="bv-dialog-head"><span>数据来源与表达方式</span><button aria-label="关闭证据说明" onClick={()=>dialog.current?.close()}><X size={19}/></button></div><h2>数据说明</h2><dl>{uniqueKinds.map(kind=><div key={kind} data-evidence={kind}><dt>{EVIDENCE_MEANING[kind].label}</dt><dd>{EVIDENCE_MEANING[kind].meaning}</dd></div>)}</dl><button className="bv-button primary" onClick={()=>dialog.current?.close()}>返回当前页面</button></dialog></>;
}
