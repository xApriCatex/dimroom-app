import { useSyncExternalStore } from 'react';

type CleanupStatus = 'idle' | 'waiting' | 'failed';
let status: CleanupStatus = 'idle';
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const current = () => status;

export function setCleanupStatus(next: CleanupStatus) {
  if (status === next) return;
  status = next;
  listeners.forEach(listener => listener());
}

export const useCleanupStatus = () => useSyncExternalStore(subscribe, current, current);
