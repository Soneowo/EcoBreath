import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { PageMotionCoordinator } from './pageMotionCoordinator';

export interface PageMotionState<Page extends string> {
  /** The pane currently committed to the document. */
  page: Page;
  /** The most recent navigation intent; highlight the rail immediately. */
  requestedPage: Page;
  /** Render these panes once, then keep them mounted with hidden/inert. */
  visited: Set<Page>;
  /** Only the page-content stage is animated, never the rail or global header. */
  stageRef: RefObject<HTMLDivElement | null>;
  navigating: boolean;
  go: (page: Page) => void;
}

export function usePageMotion<Page extends string>(initialPage: Page, reduced: boolean): PageMotionState<Page> {
  const [page, setPage] = useState(initialPage);
  const [requestedPage, setRequestedPage] = useState(initialPage);
  const [visited, setVisited] = useState(() => new Set<Page>([initialPage]));
  const [navigating, setNavigating] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const coordinatorRef = useRef<PageMotionCoordinator<Page> | null>(null);

  if (!coordinatorRef.current) {
    coordinatorRef.current = new PageMotionCoordinator(initialPage, reduced, {
      animate: (frames, options) => stageRef.current?.animate?.(frames, options) ?? null,
      readFrame: () => {
        const stage = stageRef.current;
        if (!stage) return { opacity: 1, transform: 'translateY(0px)' };
        const style = getComputedStyle(stage);
        return { opacity: style.opacity || '1', transform: style.transform === 'none' ? 'translateY(0px)' : style.transform };
      },
      onRequested: setRequestedPage,
      onCommit: nextPage => {
        setVisited(previous => previous.has(nextPage) ? previous : new Set([...previous, nextPage]));
        setPage(nextPage);
      },
      onNavigating: setNavigating,
      scrollTop: () => window.scrollTo({ top: 0, behavior: 'instant' }),
    });
  }
  const coordinator = coordinatorRef.current;

  useLayoutEffect(() => {
    coordinator.activate();
    return () => coordinator.dispose();
  }, [coordinator]);

  useLayoutEffect(() => {
    coordinator.setReduced(reduced);
    coordinator.didCommit(page);
  }, [coordinator, page, reduced]);

  return { page, requestedPage, visited, stageRef, navigating, go: coordinator.go };
}

export default usePageMotion;
