import { describe, expect, it } from 'vitest';
import {
  type Cell,
  clueOf,
  colClues,
  countSolutions,
  emptyCells,
  hasUniqueSolution,
  isSolved,
  LEVEL_COUNT,
  type Level,
  linePatterns,
  liveState,
  MAX_SIZE,
  MIN_SIZE,
  nextCell,
  parseLevel,
  parseLiveState,
  rowClues,
} from '../../src/shared/games/nonogram/rules.ts';
import { nonogramLevel, nonogramSolution } from '../support/nonogram.ts';

// Motif 5 × 5 : #.#.. / .##.. / ..#.. / ....# / ###..
const pattern: Level = {
  size: 5,
  solution: [
    true,
    false,
    true,
    false,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    false,
    true,
    false,
    false,
    false,
    false,
    false,
    false,
    true,
    true,
    true,
    true,
    false,
    false,
  ],
};

describe('règles', () => {
  it('calcule les indices des lignes et des colonnes, vide compris', () => {
    expect(clueOf([true, true, false, true])).toEqual([2, 1]);
    expect(clueOf([false, false])).toEqual([]);
    expect(rowClues(pattern)).toEqual([[1, 1], [2], [1], [1], [3]]);
    expect(colClues(pattern)).toEqual([[1, 1], [1, 1], [3, 1], [], [1]]);
  });

  it('fait tourner une case : vide, noire, croisée, vide', () => {
    expect(nextCell(0)).toBe(1);
    expect(nextCell(1)).toBe(2);
    expect(nextCell(2)).toBe(0);
  });

  it('gagne quand les cases noires sont exactement celles du motif, les croix libres', () => {
    const cells = emptyCells(pattern);
    expect(isSolved(pattern, cells)).toBe(false);
    nonogramSolution(pattern).forEach((cell) => {
      cells[cell] = 1;
    });
    expect(isSolved(pattern, cells)).toBe(true);
    // Une croix sur une case blanche ne change rien.
    cells[1] = 2;
    expect(isSolved(pattern, cells)).toBe(true);
    // Une case noire en trop ou manquante empêche la victoire.
    cells[0] = 0;
    expect(isSolved(pattern, cells)).toBe(false);
    cells[0] = 1;
    cells[1] = 1;
    expect(isSolved(pattern, cells)).toBe(false);
  });

  it('encode et relit un motif, et refuse un motif invalide', () => {
    expect(parseLevel('#.#../.##../..#../....#/###..')).toEqual(pattern);
    expect(parseLevel('#####/#####/#####/#####/#####')).toBeNull();
    expect(parseLevel('...../...../...../...../.....')).toBeNull();
    expect(parseLevel('####')).toBeNull();
    expect(parseLevel('#####/##x##/#####/#####/#####')).toBeNull();
  });
});

describe('solutions', () => {
  it('trouve les motifs d’une ligne qui respectent son indice', () => {
    expect(linePatterns(3, [1, 1]).sort((a, b) => a - b)).toEqual([0b101]);
    expect(linePatterns(4, [2])).toHaveLength(3);
    expect(linePatterns(5, [1])).toHaveLength(5);
    expect(linePatterns(5, [])).toEqual([0]);
  });

  it('vérifie qu’un motif enregistré a une solution unique', () => {
    expect(hasUniqueSolution(pattern)).toBe(true);
    // Une grille vide n'a qu'une solution par ses indices, mais le motif enregistré doit rester valide.
    expect(countSolutions(pattern, 2)).toBe(1);
    LEVELS_SIZES.forEach((size) => {
      const level = nonogramLevel(1 + (size - MIN_SIZE) * 20);
      expect(level.size).toBe(size);
      expect(hasUniqueSolution(level), `taille ${size}`).toBe(true);
    });
    expect(MAX_SIZE).toBe(10);
    expect(LEVEL_COUNT).toBe(120);
  });
});

const LEVELS_SIZES = Array.from({ length: MAX_SIZE - MIN_SIZE + 1 }, (_, index) => MIN_SIZE + index);

describe('état diffusé', () => {
  it('écrit et relit les cases, et refuse un état illisible', () => {
    const cells: Cell[] = emptyCells(pattern);
    cells[0] = 1;
    cells[1] = 2;
    const state = liveState(pattern, cells);
    expect(state).toBe('12000/00000/00000/00000/00000');
    expect(parseLiveState(state)).toEqual({ size: 5, cells });
    expect(parseLiveState('00000/00000')).toBeNull();
    expect(parseLiveState('0000a/00000/00000/00000/00000')).toBeNull();
    expect(parseLiveState('000000/000000/000000/000000/000000')).toBeNull();
  });
});
