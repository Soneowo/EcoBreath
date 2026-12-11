import type { LabDataset } from '../../data/schema-v2';
import { getPollutant,pollutantSeries,type PollutantKey } from '../../data/pollutants';

export interface StationSeries { id: string; name: string; pollutant?:PollutantKey; points: {hour:number;timestamp:string;value:number}[]; mean:number|null; minimum:number|null; maximum:number|null; peakHour:number|null; }
/** Read published records only; never synthesize past, fill hourly gaps or create a forecast. */
export function stationSeries(data:LabDataset,id:string,endHour:number,pollutant:PollutantKey='pm25'):StationSeries {
  const station=data.stations.find(site=>site.id===id);
  if(!station)throw new Error('该点位不在当前数据中。');
  const end=Math.min(24,Math.max(0,endHour));
  const points=pollutantSeries(data,id,pollutant).filter(point=>point.hour>=0&&point.hour<=end);
  const values=points.map(point=>point.value),maximum=values.length?Math.max(...values):null;
  return {id,name:station.name,pollutant,points,mean:values.length?values.reduce((sum,v)=>sum+v,0)/values.length:null,minimum:values.length?Math.min(...values):null,maximum,peakHour:points.find(point=>point.value===maximum)?.hour??null};
}
/** CSV includes source/time and neutralizes spreadsheet formulas in imported labels. */
export function stationSeriesCsv(data:LabDataset,series:StationSeries[]) {
  const cell=(value:string|number)=>'"'+String(typeof value==='string'&&/^\s*[=+@\-\t\r]/.test(value)?"'"+value:value).replaceAll('"','""')+'"';
  const samePollutant=series.every(row=>(row.pollutant??'pm25')===(series[0]?.pollutant??'pm25'));
  const rows:(string|number)[][]=[['点位ID','点位名称','数据时刻ISO','相对发布起点小时',samePollutant?getPollutant(series[0]?.pollutant??'pm25').label:'浓度值','单位','来源类型','数据集','统计口径','污染物']];
  for(const row of series){const pollutant=getPollutant(row.pollutant??'pm25');for(const point of row.points)rows.push([row.id,row.name,point.timestamp,point.hour,point.value,pollutant.unit,data.meta.source_kind,data.meta.dataset_label,'原始逐时端点；均值为端点算术平均',pollutant.label]);}
  return '\uFEFF'+rows.map(row=>row.map(cell).join(',')).join('\r\n');
}
