import raw from './demo-data.json';
import { validateDataset } from './scenario';
import type { ForecastDataset } from './types';
export interface DataAdapter { load(): ForecastDataset; }
export class MockAdapter implements DataAdapter { load():ForecastDataset{ validateDataset(raw); return structuredClone(raw); } }
export class JsonAdapter implements DataAdapter {
 constructor(private content:string){}
 load(){const parsed:unknown=JSON.parse(this.content);validateDataset(parsed);return parsed;}
}
export const loadDemo=()=>new MockAdapter().load();
export const atHour=(data:ForecastDataset,h:number)=>new Date(Date.parse(data.meta.forecast_start)+h*3600000).toISOString();
export const clockText=(data:ForecastDataset,iso:string)=>new Date(Date.parse(iso)+data.meta.utc_offset_minutes*60000).toISOString().slice(11,16);
export const dateText=(data:ForecastDataset,iso:string)=>new Date(Date.parse(iso)+data.meta.utc_offset_minutes*60000).toISOString().slice(0,10).replaceAll('-','.');
export const valueAtHour=(data:ForecastDataset,id:string,h:number)=>data.forecast.find(p=>p.station_id===id&&p.horizon_h===h)!.pollutants.pm25;
