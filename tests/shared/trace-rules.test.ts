import { describe, expect, it } from 'vitest';
import {
  applyMove,
  availableMoves,
  DIRECTIONS,
  initialState,
  isSolved,
  levelToString,
  liveState,
  parseLevel,
  parseLiveState,
  shortestSolution,
} from '../../src/shared/games/trace/rules.ts';

// L en spirale : droite, bas, gauche, bas, droite.
const SPIRAL = 'S..../####./...../.####/.....';

const levelOfText = (text: string) => {
  const level = parseLevel(text);
  if (!level) throw new Error('niveau invalide');
  return level;
};

const spiral = levelOfText(SPIRAL);

describe('règles', () => {
  it('encode et relit une grille, et refuse une grille invalide', () => {
    expect(levelToString(spiral)).toBe(SPIRAL);
    expect(parseLevel(SPIRAL)).toEqual({ size: 5, start: 0, walls: spiral.walls, openCount: 17 });
    expect(parseLevel('S..../####./...../.####/####')).toBeNull();
    expect(parseLevel('S..../####./...../.####/....X')).toBeNull();
    expect(parseLevel('...../####./...../.####/.....')).toBeNull();
    expect(parseLevel('S...S/####./...../.####/.....')).toBeNull();
    expect(parseLevel('S####/#####/#####/#####/#####')).toBeNull();
    expect(parseLevel('....')).toBeNull();
  });

  it('part avec seule la case de départ remplie', () => {
    const state = initialState(spiral);
    expect(state.head).toBe(0);
    expect(state.filledCount).toBe(1);
    expect(state.last).toBeNull();
    expect(state.filled.filter(Boolean)).toEqual([true]);
    expect(availableMoves(spiral, state)).toEqual(['right']);
  });

  it("file jusqu'au mur et remplit chaque case traversée", () => {
    const after = applyMove(spiral, initialState(spiral), 'right');
    expect(after).not.toBeNull();
    expect(after?.head).toBe(4);
    expect(after?.filledCount).toBe(5);
    expect(after?.last).toBe('right');
    expect(after?.filled.slice(0, 5)).toEqual([true, true, true, true, true]);
    // La direction suivante s'arrête au mur.
    const down = after ? applyMove(spiral, after, 'down') : null;
    expect(down?.head).toBe(14);
    expect(down?.filledCount).toBe(7);
    expect(down?.filled.slice(0, 20).filter(Boolean)).toHaveLength(7);
  });

  it('refuse une direction bloquée par un mur, le bord ou sa propre trace', () => {
    const after = applyMove(spiral, initialState(spiral), 'right');
    expect(after).not.toBeNull();
    if (!after) return;
    expect(applyMove(spiral, after, 'up')).toBeNull();
    expect(applyMove(spiral, after, 'left')).toBeNull();
    expect(applyMove(spiral, after, 'right')).toBeNull();
    expect(applyMove(spiral, initialState(spiral), 'down')).toBeNull();
    expect(applyMove(spiral, initialState(spiral), 'up')).toBeNull();
    expect(applyMove(spiral, initialState(spiral), 'left')).toBeNull();
  });

  it('gagne quand toutes les cases jouables sont remplies', () => {
    let state = initialState(spiral);
    expect(isSolved(spiral, state)).toBe(false);
    for (const direction of ['right', 'down', 'left', 'down', 'right'] as const) {
      const next = applyMove(spiral, state, direction);
      expect(next).not.toBeNull();
      if (!next) return;
      state = next;
    }
    expect(isSolved(spiral, state)).toBe(true);
    expect(state.head).toBe(24);
    expect(state.filledCount).toBe(spiral.openCount);
  });
});

describe('solveur', () => {
  it('trouve la solution la plus courte et ses directions', () => {
    expect(shortestSolution(spiral)).toEqual({
      kind: 'solved',
      moves: 5,
      directions: ['right', 'down', 'left', 'down', 'right'],
    });
  });

  it('détecte une impasse et respecte son budget', () => {
    const deadLevel = levelOfText('....../....../#.##../#.##../#.##../#....S');
    const start = initialState(deadLevel);
    expect(availableMoves(deadLevel, start).sort()).toEqual(['left', 'up']);
    const wrong = applyMove(deadLevel, start, 'left');
    expect(wrong).not.toBeNull();
    if (wrong) expect(shortestSolution(deadLevel, wrong)).toEqual({ kind: 'impossible' });
    expect(shortestSolution(deadLevel, undefined, 1).kind).toBe('limit');
  });

  it("dit qu'une grille déjà remplie n'a plus de coup à jouer", () => {
    const solved = {
      filled: Array.from({ length: 25 }, (_, cell) => cell === 0 || cell === 1),
      filledCount: 2,
      head: 1,
      last: 'right' as const,
    };
    const tiny = levelOfText('S.###/#####/#####/#####/#####');
    expect(shortestSolution(tiny, solved)).toEqual({ kind: 'solved', moves: 0, directions: [] });
  });
});

describe('état diffusé', () => {
  it("écrit, relit et valide l'état en direct", () => {
    const state = applyMove(spiral, initialState(spiral), 'right');
    expect(state).not.toBeNull();
    if (!state) return;
    const text = liveState(1, spiral, state);
    expect(text).toBe('1:4:R:11111/00000/00000/00000/00000');
    expect(parseLiveState(text)).toEqual({
      level: 1,
      head: 4,
      last: 'right',
      filled: state.filled,
      size: 5,
    });
    expect(parseLiveState('1:0:-:10000/00000/00000/00000/00000')).toMatchObject({ head: 0, last: null });
    expect(parseLiveState('1:4:R:10000/00000/00000/00000/00000')).toBeNull();
    expect(parseLiveState('1:4:X:11111/00000/00000/00000/00000')).toBeNull();
    expect(parseLiveState('x')).toBeNull();
    expect(parseLiveState('1:4:R:1111/0000/0000/0000')).toBeNull();
    expect(DIRECTIONS).toHaveLength(4);
  });
});
