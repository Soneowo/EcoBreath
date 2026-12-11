import { useState,useEffect,useRef } from 'react';
import { X, KeyRound, ExternalLink, ShieldCheck } from 'lucide-react';
import type { RasterSourceSpecification } from 'maplibre-gl';
import './imagery-settings.css';
export type ImageryConfig={provider:'tianditu'|'maptiler';key:string};
let sessionConfig:ImageryConfig|null=null;
export const readImageryConfig=()=>sessionConfig;
export const saveImageryConfig=(config:ImageryConfig|null)=>{sessionConfig=config};
export function imagerySource(config:ImageryConfig):RasterSourceSpecification{
 if(config.provider==='maptiler')return{type:'raster',url:`https://api.maptiler.com/tiles/satellite-v4/tiles.json?key=${encodeURIComponent(config.key)}`};
 return{type:'raster',tiles:[`https://t0.tianditu.gov.cn/img_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=img&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=${encodeURIComponent(config.key)}`],tileSize:256,minzoom:1,maxzoom:18,attribution:'<a href="https://www.tianditu.gov.cn/" target="_blank" rel="noopener">影像来源：天地图</a> · 国家基础地理信息中心'};
}
export default function ImagerySettings({value,onChange,onClose}:{value:ImageryConfig|null,onChange:(v:ImageryConfig|null)=>void,onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);useEffect(()=>{const trigger=document.activeElement;dialog.current?.showModal();return()=>{dialog.current?.close();if(trigger instanceof HTMLElement&&trigger.isConnected)trigger.focus()}},[]);
 const[provider,setProvider]=useState<ImageryConfig['provider']>(value?.provider??'tianditu'),[key,setKey]=useState(value?.key??''),[error,setError]=useState('');
 const apply=()=>{const k=key.trim();if(!/^[A-Za-z0-9_-]{12,256}$/.test(k)){setError('请输入该服务的有效网页地图 Key，仅填 Key 本身。');return;}if(provider==='tianditu'&&!/^[a-fA-F0-9]{32}$/.test(k)){setError('天地图 tk 应为 32 位十六进制字符。');return;}onChange({provider,key:k});onClose()};
 return <dialog ref={dialog} className="imagery-dialog bv-imagery-dialog" aria-label="高清影像接入" onCancel={onClose}>
  <div className="dialog-head"><h2>连接城市实景</h2><button aria-label="关闭高清设置" onClick={onClose}><X size={20}/></button></div>
  <p className="bv-imagery-intro">将天地图真实影像接入呼吸世界，保留空气场与站点交互。影像清晰度、日期和可用级别以服务商当地覆盖为准。</p>
  <label className="imagery-field">影像服务<select aria-label="高清影像服务" value={provider} onChange={e=>{setProvider(e.target.value as ImageryConfig['provider']);setKey('');setError('')}}><option value="tianditu">天地图 · 影像底图</option><option value="maptiler">MapTiler · Satellite</option></select></label>
  <label className="imagery-field">网页地图 Key<div className="key-input"><KeyRound size={17}/><input autoFocus type="password" autoComplete="off" spellCheck={false} aria-label="地图服务Key" aria-invalid={!!error} aria-describedby="bv-imagery-help" placeholder={provider==='tianditu'?'输入 32 位天地图 tk':'输入 MapTiler API Key'} value={key} onChange={e=>{setKey(e.target.value);setError('')}}/></div></label>
  <p id="bv-imagery-help" className="bv-imagery-help">使用你自己的网页地图授权。未配置时，本地空间地图和空气功能仍可使用。</p>
  <a className="provider-link" href={provider==='tianditu'?'https://console.tianditu.gov.cn/':'https://cloud.maptiler.com/account/keys/'} target="_blank" rel="noreferrer">前往{provider==='tianditu'?'天地图':'MapTiler'}管理 Key <ExternalLink size={14}/></a>
  <div className="science-note"><ShieldCheck size={18}/><p>Key 仅留在当前页面会话，刷新即清除，不写入导出。加载影像时仅发送给所选服务商；请配置授权来源和额度。</p></div>
  {error&&<p className="error" role="alert">{error}</p>}
  <button className="primary" onClick={apply}>连接并查看影像</button>
  {value&&<button className="secondary" onClick={()=>{onChange(null);onClose()}}>清除当前会话 Key</button>}
  <button className="text-button" onClick={onClose}>继续使用空间地图</button>
 </dialog>
}
