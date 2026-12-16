import { describe, expect, it } from 'vitest';
import {
  decodeActions,
  encodeActions,
  levelOf,
  type NonogramAction,
  nonogram,
  playActions,
  startLevel,
} from '../../src/shared/games/nonogram/definition.ts';
import { emptyCells, isSolved, LEVEL_COUNT } from '../../src/shared/games/nonogram/rules.ts';
import { nonogramLevel, nonogramSolution, nonogramWin, nonogramWinReplay } from '../support/nonogram.ts';

const level = nonogramLevel(1);
const solution = nonogramSolution(level);
const START = emptyCells(level);

describe('actions et replays', () => {
  it('encode les touchers et les annulations, et refuse un replay mal écrit', () => {
    const actions: NonogramAction[] = [{ type: 'tap', cell: 3 }, { type: 'tap', cell: 42 }, { type: 'undo' }];
    expect(encodeActions(actions)).toBe('3.42.u');
    expect(decodeActions('3.42.u')).toEqual(actions);
    expect(encodeActions([])).toBe('');
    expect(decodeActions('')).toEqual([]);
    expect(decodeActions('u')).toEqual([{ type: 'undo' }]);
    expect(decodeActions('3..4')).toBeNull();
    expect(decodeActions('3.a')).toBeNull();
    expect(decodeActions('3.')).toBeNull();
    expect(decodeActions('x')).toBeNull();
  });

  it('rejoue chaque toucher et chaque annulation, et refuse une action impossible', () => {
    const states = playActions(level, [
      { type: 'tap', cell: 0 },
      { type: 'tap', cell: 0 },
      { type: 'tap', cell: 1 },
      { type: 'undo' },
    ]);
    expect(states).toEqual([
      START,
      [1, ...START.slice(1)],
      [2, ...START.slice(1)],
      [2, 1, ...START.slice(2)],
      [2, ...START.slice(1)],
    ]);
    expect(playActions(level, [{ type: 'undo' }])).toBeNull();
    expect(playActions(level, [{ type: 'tap', cell: -1 }])).toBeNull();
    expect(playActions(level, [{ type: 'tap', cell: 25 }])).toBeNull();
  });

  it('encode et rejoue les croix du clic droit', () => {
    const actions: NonogramAction[] = [
      { type: 'tap', cell: 0 },
      { type: 'cross', cell: 0 },
      { type: 'cross', cell: 0 },
    ];
    expect(encodeActions(actions)).toBe('0.x0.x0');
    expect(decodeActions('0.x0.x0')).toEqual(actions);
    expect(decodeActions('x')).toBeNull();
    expect(decodeActions('x3.a')).toBeNull();
    const states = playActions(level, actions);
    expect(states).toEqual([START, [1, ...START.slice(1)], [2, ...START.slice(1)], START]);
    expect(playActions(level, [{ type: 'cross', cell: 25 }])).toBeNull();
  });
});

describe('définition', () => {
  it('donne la grille de chaque niveau de la campagne', () => {
    expect(levelOf(1)?.size).toBe(5);
    expect(levelOf(8)?.size).toBe(5);
    expect(levelOf(9)?.size).toBe(6);
    expect(levelOf(19)?.size).toBe(6);
    expect(levelOf(20)?.size).toBe(7);
    expect(levelOf(34)?.size).toBe(7);
    expect(levelOf(35)?.size).toBe(8);
    expect(levelOf(53)?.size).toBe(8);
    expect(levelOf(54)?.size).toBe(9);
    expect(levelOf(78)?.size).toBe(9);
    expect(levelOf(79)?.size).toBe(10);
    expect(levelOf(LEVEL_COUNT)?.size).toBe(10);
    expect(levelOf(LEVEL_COUNT + 1)).toBeNull();
    expect(startLevel('c:1')).toEqual(levelOf(1));
    expect(startLevel('c:120')).toEqual(levelOf(120));
    expect(startLevel('x:1')).toBeNull();
    expect(nonogram.isValidKey('c:1')).toBe(true);
    expect(nonogram.isValidKey('c:120')).toBe(true);
    expect(nonogram.isValidKey('c:121')).toBe(false);
    expect(nonogram.compareKeys('c:2', 'c:10')).toBeLessThan(0);
    expect(nonogram.lossCooldownMs).toBe(0);
  });

  it('ouvre les niveaux dans l’ordre de la campagne', () => {
    expect(nonogram.isUnlocked('c:2', new Set())).toBe(false);
    expect(nonogram.isUnlocked('c:2', new Set(['c:1']))).toBe(true);
    expect(nonogram.isUnlocked('c:3', new Set(['c:1']))).toBe(false);
    expect(nonogram.isUnlocked('c:1', new Set())).toBe(true);
  });

  it('reconnaît une victoire, sans score ni meilleur score possible', () => {
    expect(solution.length).toBeGreaterThan(0);
    expect(nonogram.replay('c:1', nonogramWinReplay(1))).toEqual({ finished: true, value: 0 });
    expect(nonogram.bestPossible('c:1')).toBeNull();
    expect(nonogram.bestPossible('c:120')).toBeNull();
    expect(nonogram.bestPossible('c:0')).toBeNull();
  });

  it('accepte les croix sur les cases blanches et refuse un toucher après la victoire', () => {
    const white = level.solution.findIndex((filled) => !filled);
    if (white < 0) throw new Error('case blanche attendue');
    const withCross: NonogramAction[] = [{ type: 'tap', cell: white }, { type: 'tap', cell: white }, ...nonogramWin(1)];
    expect(nonogram.replay('c:1', encodeActions(withCross))).toEqual({ finished: true, value: 0 });
    expect(nonogram.replay('c:1', encodeActions([...nonogramWin(1), { type: 'tap', cell: white }]))).toBeNull();
    expect(nonogram.replay('c:1', encodeActions([...nonogramWin(1), { type: 'undo' }]))).toBeNull();
  });

  it('accepte une partie pas finie, et refuse une partie impossible', () => {
    const black = solution[0];
    if (black === undefined) throw new Error('case noire attendue');
    const partial = encodeActions([{ type: 'tap', cell: black }, { type: 'tap', cell: black }, { type: 'undo' }]);
    expect(nonogram.replay('c:1', partial)).toEqual({ finished: false, value: 0 });
    expect(nonogram.replay('c:1', 'u')).toBeNull();
    expect(nonogram.replay('c:1', '999')).toBeNull();
    expect(nonogram.replay('c:1', 'zz')).toBeNull();
    expect(nonogram.replay('x:1', '')).toBeNull();
    expect(nonogram.replay('c:1', '')).toEqual({ finished: false, value: 0 });
  });

  it('gagne aussi en noircissant les cases dans le désordre', () => {
    const actions: NonogramAction[] = nonogramSolution(level)
      .reverse()
      .map((cell) => ({ type: 'tap', cell }));
    expect(nonogram.replay('c:1', encodeActions(actions))).toEqual({ finished: true, value: 0 });
  });

  it('l’état final correspond bien à la solution', () => {
    const states = playActions(level, nonogramWin(1));
    expect(states).not.toBeNull();
    expect(isSolved(level, states?.[states.length - 1] ?? [])).toBe(true);
  });
});
