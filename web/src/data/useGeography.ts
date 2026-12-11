import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { consumeGeography, geographyLoader, type GeographyCollection } from './geographyLoader';

/** Load on first activation; retain the same collection thereafter so hiding does not rebuild a map. */
export function useGeography(active: boolean) {
  const [collection, setCollection] = useState<GeographyCollection | null>(null), [error, setError] = useState(''), [attempt, setAttempt] = useState(0);
  const activeRef = useRef(active); activeRef.current = active;
  const snapshot = useSyncExternalStore(geographyLoader.subscribe, geographyLoader.getSnapshot, geographyLoader.getSnapshot);
  useEffect(() => {
    if (collection || !active) return;
    setError('');
    return consumeGeography(geographyLoader, { active: () => activeRef.current, loaded: setCollection, failed: failure => setError(failure.message) });
  }, [active, collection, attempt]);
  return { collection, error, snapshot, retry: () => { setError(''); setAttempt(value => value + 1); } };
}
