import { useId, useLayoutEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react';
import { Check, FileUp, Upload } from 'lucide-react';

/** EcoBreath adaptations of Aceternity's shared tab indicator and file-upload interaction.
 * Local DOM + Web Animations only; no external runtime or decorative continuous loop. */
export function SlidingSelection({ as: Tag = 'div', value, reducedMotion = false, children, className = '', ...props }: HTMLAttributes<HTMLElement> & {
  as?: 'div' | 'nav'; value: string; reducedMotion?: boolean; children: ReactNode;
}) {
  const root = useRef<HTMLElement>(null), plate = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const host = root.current, indicator = plate.current;
    if (!host || !indicator) return;
    let animation: Animation | undefined;
    let previous: { x: number; y: number; width: number; height: number } | undefined;
    const measure = (animate: boolean) => {
      const selected = host.querySelector<HTMLElement>(':scope > button[aria-pressed="true"], :scope > button[aria-current="page"]');
      if (!selected || !selected.offsetWidth || !host.offsetWidth) { indicator.hidden = true; return; }
      const before = indicator.hidden ? null : indicator.getBoundingClientRect();
      const box = host.getBoundingClientRect();
      const next = { x: selected.offsetLeft, y: selected.offsetTop, width: selected.offsetWidth, height: selected.offsetHeight };
      animation?.cancel();
      indicator.hidden = false;
      Object.assign(indicator.style, { width: `${next.width}px`, height: `${next.height}px`, transform: `translate(${next.x}px, ${next.y}px)` });
      const quiet = reducedMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (animate && before && previous && !quiet && typeof indicator.animate === 'function') {
        animation = indicator.animate([
          { transform: `translate(${before.left - box.left + host.scrollLeft}px, ${before.top - box.top + host.scrollTop}px) scale(${before.width / next.width}, ${before.height / next.height})` },
          { transform: `translate(${next.x}px, ${next.y}px) scale(1, 1)` },
        ], { duration: 260, easing: 'cubic-bezier(.16, 1, .3, 1)' });
      }
      previous = next;
    };
    measure(false);
    // A hidden retained page becomes measurable when shown; fonts and reflow also remeasure.
    const observer = new ResizeObserver(() => measure(false));
    observer.observe(host);
    const selected = host.querySelector<HTMLElement>(':scope > button[aria-pressed="true"], :scope > button[aria-current="page"]');
    if (selected) observer.observe(selected);
    const change = () => measure(true);
    host.addEventListener('eco-selection-change', change);
    return () => { observer.disconnect(); host.removeEventListener('eco-selection-change', change); animation?.cancel(); };
  }, [reducedMotion]);
  useLayoutEffect(() => { root.current?.dispatchEvent(new Event('eco-selection-change')); }, [value]);
  return <Tag {...props} ref={root as never} className={`eco-sliding-selection ${className}`}><span className="eco-selection-plate" ref={plate} aria-hidden="true" hidden />{children}</Tag>;
}

export function HistoryDropzone({ disabled, name, size, onFile, onError }: {
  disabled: boolean; name: string; size: number; onFile: (file: File) => void; onError: (message: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null), depth = useRef(0), description = useId();
  const [dragging, setDragging] = useState(false);
  const pick = (files: FileList | null) => {
    if (disabled || !files?.length) return;
    if (files.length !== 1) { onError('每次请选择一个连续 168 小时的历史 CSV 文件。'); return; }
    const file = files[0];
    if (!/\.csv$/i.test(file.name)) { onError('请选择 .csv 格式的历史数据；预测结果 JSON 请使用页面右上角的导入入口。'); return; }
    onFile(file);
  };
  return <div className="eco-history-drop" data-dragging={dragging && !disabled} data-disabled={disabled}
    onDragEnter={event => { event.preventDefault(); if (disabled || !event.dataTransfer.types.includes('Files')) return; depth.current++; setDragging(true); }}
    onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = disabled ? 'none' : 'copy'; }}
    onDragLeave={event => { event.preventDefault(); if (--depth.current <= 0) { depth.current = 0; setDragging(false); } }}
    onDrop={event => { event.preventDefault(); depth.current = 0; setDragging(false); pick(event.dataTransfer.files); }}>
    <input ref={input} type="file" accept=".csv,text/csv" className="mp-file-hidden" tabIndex={-1} disabled={disabled} aria-label="选择连续 168 小时历史 CSV" onChange={event => { pick(event.target.files); event.target.value = ''; }} />
    <button className="eco-drop-action" type="button" disabled={disabled} aria-describedby={description} onClick={() => input.current?.click()}>
      <span className="eco-drop-symbol" aria-hidden="true">{name ? <Check size={24} /> : <Upload size={24} />}</span>
      <span className="eco-drop-copy"><strong>{dragging ? '松开以读取 CSV' : name || '将历史 CSV 拖到这里'}</strong><span>{name ? `${(size / 1024).toFixed(1)} KB · 已读取，运行时校验` : '或点击选择文件 · 仅在本机读取'}</span></span>
      <FileUp size={18} className="eco-drop-file" aria-hidden="true" />
    </button>
    <p id={description} className="eco-drop-hint">CSV · 最多 2 MB · 24 站 × 连续 168 小时</p>
  </div>;
}
