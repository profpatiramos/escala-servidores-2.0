import { describe, expect, it } from "vitest";
import {
  recognitionProgress,
  recognitionRanking,
} from "../shared/recognitionProgress";

describe("apresentação do reconhecimento", () => {
  it("avança de nível no marco exato, mantendo a próxima meta aberta", () => {
    expect(recognitionProgress(99)).toEqual({
      level: 1,
      progress: 99,
      remaining: 1,
      next: 100,
    });
    expect(recognitionProgress(100)).toEqual({
      level: 2,
      progress: 0,
      remaining: 100,
      next: 200,
    });
    expect(recognitionProgress(1250)).toEqual({
      level: 13,
      progress: 50,
      remaining: 50,
      next: 1300,
    });
    expect(recognitionProgress(-5).level).toBe(1);
    expect(recognitionProgress(NaN).progress).toBe(0);
  });
  it("respeita empates sem inventar um desempate e não altera a lista original", () => {
    const entries = [
      { points: 5 },
      { points: 30 },
      { points: 30 },
      { points: 10 },
    ];
    expect(recognitionRanking(entries).map(entry => entry.position)).toEqual([
      1, 1, 3, 4,
    ]);
    expect(entries.map(entry => entry.points)).toEqual([5, 30, 30, 10]);
    expect(recognitionRanking([])).toEqual([]);
  });
});
