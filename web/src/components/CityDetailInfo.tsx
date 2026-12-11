import { useEffect, useRef } from 'react';
import { X, ExternalLink, Layers3 } from 'lucide-react';
import summary from '../data/city-detail-summary.json';
import { REGIONS, type RegionId } from '../data/regions';

export default function CityDetailInfo({ region, onClose }: { region: RegionId; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); return () => dialog.current?.close(); }, []);
  const format = (n: number) => n.toLocaleString('zh-CN');
  const zones = REGIONS.filter(r => r.id !== 'all');
  return <dialog ref={dialog} className="city-detail-dialog" aria-label="城市空间资料" onCancel={onClose}>
    <div className="city-dialog-top"><span><Layers3 size={16}/> CITY / SPATIAL DETAIL</span><button aria-label="关闭空间资料" onClick={onClose}><X size={20}/></button></div>
    <h2>细节有来处，<br/>高度也有边界。</h2>
    <p>保留原有城市地理，补充公开研究中的建筑轮廓。街区细看采用同一缩放尺度，便于查看各片区的建筑、道路与绿地。</p>
    <div className="city-detail-numbers"><div><small>建筑轮廓总数</small><strong>{format(summary.totals.building)}</strong></div><div><small>新增识别轮廓</small><strong>+{format(summary.totals.addedBuilding)}</strong></div></div>
    <div className="city-detail-table-wrap"><table><caption>以下为产品空间分组，按要素位置统计；东侧包含天心区外的周边区域。</caption><thead><tr><th>片区</th><th>原有建筑</th><th>新增轮廓</th><th>当前建筑</th></tr></thead><tbody>{zones.map(r => {
      const count = summary.byZone[r.id as keyof typeof summary.byZone];
      return <tr key={r.id} className={region === r.id ? 'city-active-row' : ''}><th>{r.label}</th><td>{format(count.beforeBuilding)}</td><td>+{format(count.addedBuilding)}</td><td>{format(count.building)}</td></tr>;
    })}</tbody></table></div>
    <dl className="city-source-facts"><div><dt>轮廓来源</dt><dd>OSM 社区绘制 + Overture 收录的东亚遥感识别轮廓。识别结果可能存在遗漏或误差。</dd></div><div><dt>高度来源</dt><dd>{format(summary.totals.osmHeight)} 栋有 OSM 高度标注；{format(summary.totals.levelsHeight)} 栋按楼层推算。其余使用 8 m 示意体块，不能作为真实楼高。</dd></div><div><dt>资料时间</dt><dd>Overture 2026-09-23.1；研究数据发布于 2023 年。发布时间不代表所有建筑的拍摄或更新日期。</dd></div></dl>
    <p className="city-detail-caption">这是建筑轮廓与高度资料构成的 2.5D 展示。空气数据与节点仍按各自来源标记，空间补充不改变预测。</p>
    <div className="city-source-links"><a href="https://docs.overturemaps.org/attribution/" target="_blank" rel="noopener noreferrer">Overture 数据来源 <ExternalLink size={13}/></a><a href="https://doi.org/10.5281/zenodo.8174931" target="_blank" rel="noopener noreferrer">东亚建筑研究 <ExternalLink size={13}/></a></div>
    <button className="lab-primary" onClick={onClose}>回到城市地图</button>
  </dialog>;
}
