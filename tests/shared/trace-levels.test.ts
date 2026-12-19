import { describe, expect, it } from 'vitest';
import { generateLevel, generateLevels, levelSize, SIZE_ENDS } from '../../src/shared/games/trace/generate.ts';
import { LEVELS } from '../../src/shared/games/trace/levels.ts';
import { LEVEL_COUNT, levelToString, parseLevel, shortestSolution } from '../../src/shared/games/trace/rules.ts';

describe('campagne', () => {
  it('agrandit la grille de 5 à 8 cases de côté', () => {
    expect(SIZE_ENDS).toEqual([10, 35, 65, LEVEL_COUNT]);
    const boundaries = [1, 10, 11, 35, 36, 65, 66, 100];
    expect(boundaries.map(levelSize)).toEqual([5, 5, 6, 6, 7, 7, 8, 8]);
    expect(boundaries.map((level) => parseLevel(LEVELS[level - 1] ?? '')?.size)).toEqual([5, 5, 6, 6, 7, 7, 8, 8]);
  });

  it('enregistre cent niveaux valides, distincts et solubles', () => {
    expect(LEVELS).toHaveLength(LEVEL_COUNT);
    expect(new Set(LEVELS).size).toBe(LEVEL_COUNT);
    LEVELS.forEach((text, index) => {
      const level = parseLevel(text);
      expect(level, `niveau ${index + 1}`).not.toBeNull();
      if (!level) return;
      expect(levelToString(level)).toBe(text);
      const result = shortestSolution(level);
      expect(result.kind, `niveau ${index + 1}`).toBe('solved');
    });
  }, 120_000);

  it('génère le même niveau pour une même graine', () => {
    const first = generateLevel(33);
    const second = generateLevel(33);
    expect(levelToString(first)).toBe(levelToString(second));
    expect(first).toEqual(second);
    expect(levelToString(generateLevel(80))).toBe(LEVELS[79]);
    expect(generateLevels(3)).toEqual(LEVELS.slice(0, 3));
  }, 120_000);

  it('augmente la difficulté à l’intérieur de chaque taille', () => {
    const moves = LEVELS.map((text) => {
      const level = parseLevel(text);
      if (!level) throw new Error('niveau invalide');
      const result = shortestSolution(level);
      if (result.kind !== 'solved') throw new Error('niveau insoluble');
      return result.moves;
    });
    const average = (from: number, to: number) => {
      const values = moves.slice(from, to);
      return values.reduce((sum, value) => sum + value, 0) / values.length;
    };
    expect(average(25, 35)).toBeGreaterThan(average(10, 20));
    expect(average(55, 65)).toBeGreaterThan(average(35, 45));
    expect(average(90, 100)).toBeGreaterThan(average(65, 75));
    expect(moves[0]).toBeGreaterThanOrEqual(11);
    expect(moves[60]).toBeGreaterThanOrEqual(24);
    expect(moves[99]).toBeGreaterThanOrEqual(28);
  });
});
