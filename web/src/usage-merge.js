// What the + menu shows after a usage read: the counters the server returned, plus the last value of any counter it left out
// (the server omits a counter it could not read). `prev` is null before the first read; [] means nothing could be read.
export function mergeUsage(prev, rows) {
  const fresh = Array.isArray(rows) ? rows : [];
  const kept = (prev || []).filter((u) => !fresh.some((r) => r.key === u.key));
  return fresh.length || kept.length ? [...fresh, ...kept] : [];
}
