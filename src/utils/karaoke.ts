export function karaokeRows(active: number, count: number) {
  const first = Math.max(active, 0);
  return [first, first + 1].filter(i => i < count);
}

export function lyricPosition(lines: { timeMs: number }[], currentMs: number, duration: number) {
  let pos = -1;
  while (pos + 1 < lines.length && lines[pos + 1].timeMs <= currentMs) pos++;
  if (pos < 0) return { activeVisiblePos: -1, lineProgress: 0 };
  const start = lines[pos].timeMs;
  const end = lines[pos + 1]?.timeMs ?? Math.min(duration, start + 8000);
  return {
    activeVisiblePos: pos,
    lineProgress: Math.min(1, (currentMs - start) / Math.max(1, end - start)),
  };
}
