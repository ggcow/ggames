import { describe, expect, it } from 'vitest';
import { complexity, generateLevel, levelSize } from '../../src/shared/games/nonogram/generate.ts';
import { LEVELS } from '../../src/shared/games/nonogram/levels.ts';
import { countSolutions, LEVEL_COUNT, levelToString, parseLevel } from '../../src/shared/games/nonogram/rules.ts';

describe('campagne', () => {
  it('agrandit la grille vite, de 5 à 10 cases de côté', () => {
    const boundaries = [1, 8, 9, 19, 20, 34, 35, 53, 54, 78, 79, 120];
    expect(boundaries.map((level) => parseLevel(LEVELS[level - 1] ?? '')?.size)).toEqual([
      5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10,
    ]);
    expect(boundaries.map(levelSize)).toEqual([5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10]);
  });

  it('enregistre cent vingt grilles valides, distinctes, sans barre pleine et à solution unique', () => {
    expect(LEVELS).toHaveLength(LEVEL_COUNT);
    expect(new Set(LEVELS).size).toBe(LEVEL_COUNT);
    LEVELS.forEach((text, index) => {
      const level = parseLevel(text);
      expect(level, `niveau ${index + 1}`).not.toBeNull();
      if (!level) return;
      expect(countSolutions(level, 2), `niveau ${index + 1}`).toBe(1);
      const { size, solution } = level;
      for (let line = 0; line < size; line++) {
        const row = solution.slice(line * size, (line + 1) * size);
        const col = Array.from({ length: size }, (_, rowIndex) => solution[rowIndex * size + line] === true);
        expect(row.every(Boolean), `ligne ${line + 1} du niveau ${index + 1}`).toBe(false);
        expect(col.every(Boolean), `colonne ${line + 1} du niveau ${index + 1}`).toBe(false);
      }
    });
  }, 120_000);

  it('génère le même niveau pour une même graine', () => {
    const first = generateLevel(33);
    const second = generateLevel(33);
    expect(levelToString(first)).toBe(levelToString(second));
    expect(first).toEqual(second);
  });

  it('augmente le nombre de suites noires à l’intérieur d’une taille', () => {
    const first = parseLevel(LEVELS[0] ?? '');
    const last = parseLevel(LEVELS[7] ?? '');
    expect(first).not.toBeNull();
    expect(last).not.toBeNull();
    if (first && last) expect(complexity(last)).toBeGreaterThan(complexity(first));
    const tenFirst = parseLevel(LEVELS[78] ?? '');
    const tenLast = parseLevel(LEVELS[119] ?? '');
    if (tenFirst && tenLast) expect(complexity(tenLast)).toBeGreaterThan(complexity(tenFirst));
  });
});
