/** Put `key` in `m` as the newest entry, dropping the oldest beyond `max`. */
export function remember<K, V>(m: Map<K, V>, key: K, val: V, max: number) {
  m.delete(key);
  m.set(key, val);
  while (m.size > max) m.delete(m.keys().next().value as K);
}
