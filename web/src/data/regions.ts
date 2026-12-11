import type { Station } from './types';
export type RegionId='all'|'north'|'central'|'south'|'yanghu'|'east';
export const REGIONS: {id:RegionId,label:string,en:string}[]=[
 {id:'all',label:'全景总览',en:'DISTRICT OVERVIEW'},
 {id:'north',label:'北部城芯',en:'NORTHERN URBAN'},
 {id:'central',label:'中部城区',en:'CENTRAL URBAN'},
 {id:'south',label:'南部绿心',en:'SOUTHERN GREEN'},
 {id:'yanghu',label:'洋湖对照',en:'YANGHU REFERENCE'},
 {id:'east',label:'东侧周边',en:'EASTERN SURROUNDINGS'},
];
export const stationZone=(s:Station):Exclude<RegionId,'all'>=>s.zone??(s.lon>=113.04?'east':s.lon<112.949&&s.lat>28.10&&s.lat<28.15?'yanghu':s.lat>=28.13?'north':s.lat>=28.04?'central':'south');
export const zoneLabel=(s:Station)=>REGIONS.find(r=>r.id===stationZone(s))!.label;
export const MAP_BOUNDS:[[number,number],[number,number]]=[[112.905,27.955],[113.11,28.21]];

export const EAST_VIEW_BOUNDS:[[number,number],[number,number]]=[[112.920,27.965],[113.105,28.205]];
