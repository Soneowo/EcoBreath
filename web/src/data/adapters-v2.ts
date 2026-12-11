import { validateDataset } from './scenario';
import demo from './demo-data.json';
import { loadSimulatedDataset, POLLUTANTS } from './pollutants';
import type { LabDataset,LabSite,SiteRole,SourceKind,LabStatus } from './schema-v2';
const roles:SiteRole[]=['demo_site','candidate_site','observed_station','mobile_sensor'];
/** V2 adds provenance while preserving the validated V1 numerical engine payload. */
export function toLabDataset(input:unknown):LabDataset {
 validateDataset(input);const data=structuredClone(input) as LabDataset;
 delete (data.meta.pollutant_units as Record<string, unknown>).co;
 for(const point of data.forecast)delete (point.pollutants as Record<string, unknown>).co;
 for(const pollutant of POLLUTANTS){
  const unit=data.meta.pollutant_units[pollutant.id];
  const supplied=data.forecast.some(point=>point.pollutants[pollutant.id]!==undefined);
  if((supplied||unit!==undefined)&&unit!==pollutant.unit)throw new Error(`${pollutant.label} 单位必须为 ${pollutant.unit}。`);
  if(data.forecast.some(point=>{const value=point.pollutants[pollutant.id];return value!==undefined&&(typeof value!=='number'||!Number.isFinite(value)||value<0)}))throw new Error(`${pollutant.label} 浓度必须为非负有限数值。`);
 }
 if(data.protocol_version!==undefined&&data.protocol_version!=='2.0')throw new Error('不支持的数据协议版本。');
 const sourceKind=data.meta.source_kind??(data.meta.source==='mock'?'DEMO':'MODEL');
 if(!(['DEMO','MODEL','OBSERVED'] as SourceKind[]).includes(sourceKind))throw new Error('来源状态无效。');
 if((data.meta.source==='mock')!==(sourceKind==='DEMO'))throw new Error('来源徽标与底层数据来源不一致。');
 if(sourceKind==='OBSERVED'&&(!data.meta.observed_until||!Number.isFinite(Date.parse(data.meta.observed_until))))throw new Error('观测数据必须声明有效 observed_until。');
 if(sourceKind==='OBSERVED'&&data.forecast.some(point=>Date.parse(point.timestamp)>Date.parse(data.meta.observed_until!)))throw new Error('观测序列不可包含晚于 observed_until 的时刻。');
 const status:LabStatus=sourceKind==='DEMO'?'demonstration':sourceKind==='OBSERVED'?'observed':'computed';
 const stations=data.stations.map(s=>{
  const role=s.site_role??(data.meta.source==='mock'&&Number(s.id.slice(1))<=6?'demo_site':'candidate_site');
  if(!roles.includes(role))throw new Error(`${s.id} 的节点角色无效。`);
  if(s.installed!==undefined&&typeof s.installed!=='boolean')throw new Error('installed 必须为布尔值。');
  if(s.deployable!==undefined&&typeof s.deployable!=='boolean')throw new Error('deployable 必须为布尔值。');
  if(sourceKind==='DEMO'&&s.installed===true)throw new Error('DEMO 节点不可声明真实设备已经安装。');
  if(role==='observed_station'&&(s.installed!==true||sourceKind==='DEMO'))throw new Error('真实已有站必须显式 installed:true，且不可使用 DEMO 来源。');
  const cost=s.deployment_cost??null;if(cost!==null&&(!Number.isFinite(cost)||cost<0))throw new Error('部署成本必须为非负有限值或 null。');
  return {...s,site_role:role,installed:s.installed??false,deployable:s.deployable??role==='candidate_site',deployment_cost:cost,source:sourceKind,status} as LabSite;
 });
 const uncertainty=data.meta.uncertainty_kind??'stress_scenario';
 if(!['stress_scenario','none','ensemble','calibrated_quantiles'].includes(uncertainty))throw new Error('不确定性来源无效。');
 const forecast=data.forecast.map(p=>{
  if(p.member_id!==undefined&&(typeof p.member_id!=='string'||!p.member_id.trim()))throw new Error('member_id 必须是非空文本。');
  if(p.quantiles!==undefined){const q=p.quantiles;if(!q||![q.q10,q.q50,q.q90].every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0)||q.q10>q.q50||q.q50>q.q90)throw new Error('分位数必须为非负有限且 q10≤q50≤q90。');}
  if(p.ensembleMembers!==undefined){if(!Array.isArray(p.ensembleMembers)||!p.ensembleMembers.length||p.ensembleMembers.some(m=>!m||typeof m.member_id!=='string'||!m.member_id.trim()||typeof m.pm25!=='number'||!Number.isFinite(m.pm25)||m.pm25<0)||new Set(p.ensembleMembers.map(m=>m.member_id)).size!==p.ensembleMembers.length)throw new Error('集合成员必须有唯一标识与非负有限浓度。');}
  return {...p,source:sourceKind,status};
 });
 return {...data,protocol_version:'2.0',meta:{...data.meta,source_kind:sourceKind,status,uncertainty_kind:uncertainty,observed_until:data.meta.observed_until??null},stations,forecast};
}
export const loadLabDemo=()=>toLabDataset(demo);
export const loadLabSimulation=()=>toLabDataset(loadSimulatedDataset());
export const importLabDataset=(text:string)=>toLabDataset(JSON.parse(text));
