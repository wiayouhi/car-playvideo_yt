// คำขอเดียวกันจากหลายคนใช้ผลร่วมกัน
const store = new Map<string, { until: number; value: Promise<unknown> }>();

export function shared<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
  const hit = store.get(key);
  if (hit && hit.until > Date.now()) return hit.value as Promise<T>;
  const value = load();
  store.set(key, { until: Date.now() + ttl, value });
  value.catch(() => store.delete(key));
  if (store.size > 2000) store.delete(store.keys().next().value as string);
  return value;
}
