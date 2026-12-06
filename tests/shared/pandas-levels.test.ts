import { describe, expect, it } from 'vitest';
import { LEVELS } from '../../src/shared/games/pandas/levels.ts';
import { findSolutions, LEVEL_COUNT, parseGrid } from '../../src/shared/games/pandas/rules.ts';

describe('campagne', () => {
  it('agrandit la grille par paliers, de 5 à 12 cases de côté', () => {
    const sizeAt = (level: number) => parseGrid(LEVELS[level - 1] ?? '')?.size;
    expect([1, 10, 11, 25, 26, 45, 46, 65, 66, 85, 86, 120, 121, 140, 141, 160].map(sizeAt)).toEqual([
      5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12,
    ]);
  });

  it('enregistre cent soixante grilles valides et distinctes', () => {
    expect(LEVELS).toHaveLength(LEVEL_COUNT);
    expect(new Set(LEVELS).size).toBe(LEVEL_COUNT);
    LEVELS.forEach((text) => {
      expect(parseGrid(text)).not.toBeNull();
    });
    // La dernière page est entièrement en 12 × 12.
    for (let level = 141; level <= LEVEL_COUNT; level++) expect(parseGrid(LEVELS[level - 1] ?? '')?.size).toBe(12);
  });

  it('donne à chaque grille une seule solution', () => {
    LEVELS.forEach((text, index) => {
      const grid = parseGrid(text);
      expect(grid).not.toBeNull();
      if (grid) expect(findSolutions(grid, 2).solutions, `niveau ${index + 1}`).toHaveLength(1);
    });
  }, 300_000);
});
