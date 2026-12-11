import type { ForecastDataset, ScenarioEvaluation, ScenarioAlternative, RecommendationResult } from '../data/types';
import { clockText, dateText } from '../data/adapters';
export function download(blob:Blob,name:string){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
export function exportRecord(data:ForecastDataset,selected:ScenarioEvaluation,result:RecommendationResult){download(new Blob([JSON.stringify({meta:data.meta,exported_at:new Date().toISOString(),planning_clock:result.search.decisionTime,selected,comparison:result,rule:'L = activityWeight × integral PM2.5(t) dt; not AQI, medical risk, inhaled dose or emissions reduction.'},null,2)],{type:'application/json'}),'EcoBreath_行动记录.json');}
export async function exportCard(data:ForecastDataset,selected:ScenarioEvaluation,result:RecommendationResult){
 const c=document.createElement('canvas');c.width=1400;c.height=1000;const g=c.getContext('2d')!;g.fillStyle='#f9fcf8';g.fillRect(0,0,c.width,c.height);g.fillStyle='#00877d';g.fillRect(70,74,7,46);g.strokeStyle='#d8e6da';g.lineWidth=1;g.strokeRect(35,35,1330,930);
 const text=(t:string,x:number,y:number,size:number,color='#33574e',bold=false)=>{g.font=`${bold?'600':'400'} ${size}px "Microsoft YaHei",sans-serif`;g.fillStyle=color;g.fillText(t,x,y)};
 text('EcoBreath   城市生态呼吸体',104,108,35,'#00877d',true);text(data.meta.source==='mock'?'模拟数据 · 作品展示':'导入数据 · 来源由用户声明',70,170,23,'#65816d');
 text('活动安排建议',70,270,60,'#254d42',true);const s=data.stations.find(s=>s.id===selected.input.stationId)!;
 text(`${dateText(data,selected.input.startTime)}   ${clockText(data,selected.input.startTime)}–${clockText(data,selected.endTime)}`,70,355,44);text(`${s.name}  /  ${selected.input.durationMinutes} 分钟`,70,420,36,'#709079');
 text('相对暴露负荷',70,524,24,'#809d87');text(selected.relativeLoad.toFixed(2),70,620,80,'#24835e',true);text(`原方案 ${result.baseline.relativeLoad.toFixed(2)}`,630,548,31,'#8b9b7e');const reduction=(selected as ScenarioAlternative).reductionPercent??0;text(`${data.meta.source==='mock'?'示例比较':'本次比较'}低 ${reduction.toFixed(1)}%`,630,614,44,'#408454');
 text('计算依据  活动权重 × PM2.5 浓度的时间积分',70,710,25,'#65816d');text(`活动权重 ${selected.input.activityWeight}（自定义示例规则） · 完整时段均值 ${selected.meanPm25.toFixed(1)} µg/m³`,70,760,23,'#81977d');
 text('仅供方案比较，非医学风险、官方 AQI 或吸入剂量。',70,837,25,'#8c8f74');text('不代表污染治理效果；执行前需核对真实预报、场地与活动要求。',70,884,25,'#8c8f74');text(`计划时钟 ${dateText(data,result.search.decisionTime)} ${clockText(data,result.search.decisionTime)}  ·  ${data.meta.source==='mock'?'固定示范场景':'实际决策时间'}`,70,948,20,'#839a7c');
 const blob=await new Promise<Blob>((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(new Error('卡片导出失败')),'image/png'));download(blob,'EcoBreath_行动卡片.png');
}
