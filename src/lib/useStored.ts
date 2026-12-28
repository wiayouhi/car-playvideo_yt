'use client';

import { useCallback, useLayoutEffect, useState } from 'react';

// จำสถานะหน้าจอไว้ในเครื่อง (localStorage) และอ่านกลับก่อนวาดจอ
export function useStored<T>(key: string, initial: T) {
  const [value, setValue] = useState(initial);
  useLayoutEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null) setValue(JSON.parse(raw));
    } catch {}
  }, [key]);
  const set = useCallback((next: T | ((prev: T) => T)) => {
    setValue((prev) => {
      const result = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
      try { localStorage.setItem(key, JSON.stringify(result)); } catch {}
      return result;
    });
  }, [key]);
  return [value, set] as const;
}
