import { useEffect, useId, useRef, useState } from 'react';
import { concentrationColor } from './AirMap';

export default function Trend({values,hour,onChange,large=false,labels}: {
  values:number[]; hour:number; onChange?:(h:number)=>void; large?:boolean; labels?:string[];
}) {
  const id = useId().replaceAll(':',''), chart = useRef<SVGSVGElement>(null);
  const [size,setSize] = useState({width:800,height:large?260:195});
  // Match SVG units to rendered pixels so labels remain readable at every card width.
  // This observes layout only; it does not change the data sequence or time selection.
  useEffect(() => {
    const element = chart.current;
    if (!element) return;
    const measure = () => {
      const bounds = element.getBoundingClientRect();
      const width = Math.floor(bounds.width), height = Math.floor(bounds.height);
      if (width > 0 && height > 0) setSize(current =>
        current.width===width&&current.height===height ? current : {width,height});
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [large]);
  const w = size.width, h = size.height;
  const plotTop = Math.min(23,Math.max(6,h*.12));
  const plotBottom = Math.min(30,Math.max(22,h*.12));
  const plotBase = h-plotBottom;
  const max = Math.ceil(Math.max(...values)/40)*40+20;
  const px = (i:number) => 30+i/24*(w-47), py = (v:number) => plotBase-v/max*(plotBase-plotTop);
  const line = values.map((v,i) => `${px(i)},${py(v)}`).join(' ');
  const markerHour = Math.max(0,Math.min(24,hour<0?hour+24:hour));
  const lo = Math.floor(markerHour), hi = Math.min(24,lo+1);
  const markerValue = values[lo]+(values[hi]-values[lo])*(markerHour-lo);
  const markerLabel = labels?.[lo]
    ? (Number.isInteger(markerHour)?labels[lo]:`${labels[lo].slice(0,2)}:30`)
    : `+${markerHour}h`;
  const markerWidth = Math.min(196,w-47);
  const markerLeft = Math.max(30,Math.min(w-17-markerWidth,px(markerHour)-markerWidth/2));
  return <svg ref={chart} className={`trend ${large?'large':''}`} style={{height:large?260:195}}
    viewBox={`0 0 ${w} ${h}`} role="img" aria-label="未来24小时 PM2.5 预测趋势，单位微克每立方米"
    onClick={event => {
      if (!onChange) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      onChange(Math.max(0,Math.min(24,Math.round(((event.clientX-bounds.left)/bounds.width*w-30)/(w-47)*24))));
    }}>
    <defs><linearGradient id={`area-${id}`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#34a58b" stopOpacity=".20"/><stop offset="1" stopColor="#34a58b" stopOpacity=".01"/></linearGradient></defs>
    {[0,40,80,120,160].filter(value => value<=max).map(value => <g key={value}>
      <line x1="30" y1={py(value)} x2={w-17} y2={py(value)} stroke="#e4ede8" strokeDasharray="3 6"/>
      {large&&<text x="25" y={py(value)+4} textAnchor="end" fill="var(--bv-muted)" fontSize="12">{value}</text>}
    </g>)}
    <polygon points={`${px(0)},${plotBase} ${line} ${px(24)},${plotBase}`} fill={`url(#area-${id})`}/>
    <polyline points={line} fill="none" stroke="#3b9d84" strokeWidth={large?2.8:4} strokeLinejoin="round"/>
    <line x1={px(markerHour)} y1={Math.min(13,plotTop)} x2={px(markerHour)} y2={plotBase+3} stroke="#9fb9ad" strokeDasharray="4 5"/>
    <circle cx={px(markerHour)} cy={py(markerValue)} r={large?8:12} fill={concentrationColor(markerValue)} opacity=".12"/>
    <circle cx={px(markerHour)} cy={py(markerValue)} r={large?4:7} fill="#fff" stroke="#288b73" strokeWidth={large?2:3}/>
    {[0,4,8,12,16,20,24].filter((_,index) => large||index%2===0).map(index => <text key={index}
      x={px(index)} y={h-6} textAnchor="middle" fontSize="12" fill="var(--bv-muted)">
      {labels?.[index]??`${String((8+index)%24).padStart(2,'0')}:00`}
    </text>)}
    {large&&<g>
      <rect x={markerLeft} y="3" width={markerWidth} height="28" rx="6" fill="var(--bv-paper)" stroke="#d7eade"/>
      <text x={markerLeft+markerWidth/2} y="21" textAnchor="middle" fontSize="12" fill="var(--bv-ink)">
        {markerLabel} · {markerValue.toFixed(1)} µg/m³
      </text>
    </g>}
  </svg>;
}
