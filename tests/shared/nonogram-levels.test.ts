import { describe, expect, it } from 'vitest';
import { generateLevel, pageSize } from '../../src/shared/games/nonogram/generate.ts';
import { LEVELS } from '../../src/shared/games/nonogram/levels.ts';
import { countSolutions, LEVEL_COUNT, levelToString, parseLevel } from '../../src/shared/games/nonogram/rules.ts';

describe('campagne', () => {
  it('agrandit la grille par pages de 20, de 5 à 10 cases de côté', () => {
    const sizeAt = (level: number) => parseLevel(LEVELS[level - 1] ?? '')?.size;
    expect([1, 20, 21, 40, 41, 60, 61, 80, 81, 100, 101, 120].map(sizeAt)).toEqual([
      5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10,
    ]);
    expect([1, 20, 21, 40, 41, 60, 61, 80, 81, 100, 101, 120].map(pageSize)).toEqual([
      5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10,
    ]);
  });

  it('enregistre cent vingt grilles valides, distinctes et à solution unique', () => {
    expect(LEVELS).toHaveLength(LEVEL_COUNT);
    expect(new Set(LEVELS).size).toBe(LEVEL_COUNT);
    LEVELS.forEach((text, index) => {
      const level = parseLevel(text);
      expect(level, `niveau ${index + 1}`).not.toBeNull();
      if (level) expect(countSolutions(level, 2), `niveau ${index + 1}`).toBe(1);
    });
  }, 120_000);

  it('génère le même niveau pour une même graine', () => {
    const first = generateLevel(33);
    const second = generateLevel(33);
    expect(levelToString(first)).toBe(levelToString(second));
    expect(first).toEqual(second);
  });
});
