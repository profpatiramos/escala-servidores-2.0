/** Presentation milestones only: never creates transactions or achievements. */
export function recognitionProgress(points: number) {
  const total = Math.max(0, Math.floor(Number.isFinite(points) ? points : 0));
  const level = Math.floor(total / 100) + 1;
  return {
    level,
    progress: total % 100,
    remaining: 100 - (total % 100),
    next: level * 100,
  };
}

export function recognitionRanking<T extends { points: number }>(entries: T[]) {
  const sorted = [...entries].sort((a, b) => b.points - a.points);
  let position = 0;
  return sorted.map((entry, index) => {
    if (index === 0 || entry.points !== sorted[index - 1].points)
      position = index + 1;
    return { ...entry, position };
  });
}
