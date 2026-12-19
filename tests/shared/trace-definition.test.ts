import { describe, expect, it } from 'vitest';
import { campaignKey } from '../../src/shared/games/campaign.ts';
import {
  decodeActions,
  encodeActions,
  levelOf,
  playActions,
  startLevel,
  type TraceAction,
  trace,
} from '../../src/shared/games/trace/definition.ts';
import { applyMove, initialState, isSolved, levelToString, parseLevel } from '../../src/shared/games/trace/rules.ts';
import { traceWin, traceWinReplay } from '../support/trace.ts';

const spiral = parseLevel('S..../####./...../.####/.....');
if (!spiral) throw new Error('niveau de test invalide');

describe('actions et replays', () => {
  it('encode et décode les directions et les annulations, et refuse un replay mal écrit', () => {
    const actions: TraceAction[] = [
      { type: 'move', direction: 'right' },
      { type: 'move', direction: 'down' },
      { type: 'undo' },
      { type: 'move', direction: 'left' },
    ];
    expect(encodeActions(actions)).toBe('RDuL');
    expect(decodeActions('RDuL')).toEqual(actions);
    expect(encodeActions([])).toBe('');
    expect(decodeActions('')).toEqual([]);
    expect(decodeActions('R?')).toBeNull();
    expect(decodeActions('x')).toBeNull();
    expect(decodeActions('r')).toBeNull();
    expect(decodeActions('R L')).toBeNull();
  });

  it('rejoue les directions et les annulations, et refuse une direction impossible', () => {
    const start = initialState(spiral);
    const right = applyMove(spiral, start, 'right');
    if (!right) throw new Error('coup attendu');
    const down = applyMove(spiral, right, 'down');
    if (!down) throw new Error('coup attendu');
    expect(playActions(spiral, [{ type: 'move', direction: 'right' }])).toEqual([start, right]);
    expect(
      playActions(spiral, [
        { type: 'move', direction: 'right' },
        { type: 'move', direction: 'down' },
        { type: 'undo' },
      ]),
    ).toEqual([start, right, down, right]);
    expect(playActions(spiral, [{ type: 'undo' }])).toBeNull();
    expect(playActions(spiral, [{ type: 'move', direction: 'down' }])).toBeNull();
    expect(
      playActions(spiral, [
        { type: 'move', direction: 'right' },
        { type: 'move', direction: 'left' },
      ]),
    ).toBeNull();
  });
});

describe('définition', () => {
  it('donne la grille de chaque niveau de la campagne', () => {
    expect(levelOf(1)?.size).toBe(5);
    expect(levelOf(2)?.size).toBe(5);
    expect(levelOf(3)?.size).toBe(6);
    expect(levelOf(10)?.size).toBe(6);
    expect(levelOf(11)?.size).toBe(7);
    expect(levelOf(30)?.size).toBe(7);
    expect(levelOf(31)?.size).toBe(8);
    expect(levelOf(100)?.size).toBe(8);
    expect(levelOf(0)).toBeNull();
    expect(levelOf(101)).toBeNull();
    expect(startLevel('c:1')).toEqual(levelOf(1));
    expect(startLevel('c:100')).toEqual(levelOf(100));
    expect(startLevel('x:1')).toBeNull();
    expect(trace.isValidKey('c:1')).toBe(true);
    expect(trace.isValidKey('c:100')).toBe(true);
    expect(trace.isValidKey('c:101')).toBe(false);
    expect(trace.compareKeys('c:2', 'c:10')).toBeLessThan(0);
    expect(trace.lossCooldownMs).toBe(0);
  });

  it("ouvre les niveaux dans l'ordre de la campagne", () => {
    expect(trace.isUnlocked('c:2', new Set())).toBe(false);
    expect(trace.isUnlocked('c:2', new Set(['c:1']))).toBe(true);
    expect(trace.isUnlocked('c:3', new Set(['c:1']))).toBe(false);
    expect(trace.isUnlocked('c:1', new Set())).toBe(true);
  });

  it('valide une victoire, compte les directions et retire la dernière par annulation', () => {
    const win = traceWin(1);
    const replay = traceWinReplay(1);
    expect(trace.replay('c:1', replay)).toEqual({ finished: true, value: win.length });
    const first = win[0];
    if (!first) throw new Error('coup attendu');
    const withUndo = encodeActions([first, { type: 'undo' }, ...win]);
    expect(trace.replay('c:1', withUndo)).toEqual({ finished: true, value: win.length });
    expect(trace.replay('c:1', encodeActions([first]))).toEqual({ finished: false, value: 1 });
    expect(trace.replay('c:1', encodeActions(win.slice(0, -1)))).toEqual({ finished: false, value: win.length - 1 });
  });

  it('refuse une victoire incomplète, une action après la victoire ou un replay impossible', () => {
    const win = traceWin(1);
    expect(trace.replay('c:1', encodeActions(win.slice(0, -1)))).toEqual({ finished: false, value: win.length - 1 });
    expect(trace.replay('c:1', encodeActions([...win, { type: 'undo' }]))).toBeNull();
    expect(trace.replay('c:1', 'u')).toBeNull();
    const first = win[0];
    if (first?.type !== 'move') throw new Error('coup attendu');
    const opposite = { up: 'down', down: 'up', left: 'right', right: 'left' } as const;
    expect(
      trace.replay('c:1', encodeActions([first, { type: 'move', direction: opposite[first.direction] }])),
    ).toBeNull();
    expect(trace.replay('c:1', 'zz')).toBeNull();
    expect(trace.replay('x:1', '')).toBeNull();
    expect(trace.replay('c:1', '')).toEqual({ finished: false, value: 0 });
  });

  it("n'annonce aucun diamant et valide les solutions les plus courtes", () => {
    for (const key of ['c:1', 'c:50', 'c:100', 'c:0', 'x:1']) expect(trace.bestPossible(key)).toBeNull();
    for (const level of [1, 50, 100]) {
      expect(trace.replay(campaignKey(level), traceWinReplay(level))).toEqual({
        finished: true,
        value: traceWin(level).length,
      });
    }
  });

  it('garde une trace finale conforme à la grille', () => {
    const states = playActions(levelOf(1) as NonNullable<ReturnType<typeof levelOf>>, traceWin(1));
    expect(states).not.toBeNull();
    const last = states?.[states.length - 1];
    if (!last) throw new Error('état final attendu');
    expect(isSolved(levelOf(1) as NonNullable<ReturnType<typeof levelOf>>, last)).toBe(true);
    expect(levelToString(spiral).length).toBeGreaterThan(0);
  });
});
