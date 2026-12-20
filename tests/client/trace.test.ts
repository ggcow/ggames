import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameView } from '../../src/client/games/client-game.ts';
import { cellSize, renderBoard } from '../../src/client/games/trace/board.ts';
import { traceClient } from '../../src/client/games/trace/index.ts';
import { mountTracePlay } from '../../src/client/games/trace/play.ts';
import { mountTraceReplay } from '../../src/client/games/trace/replay.ts';
import { TRACE_STRINGS } from '../../src/client/games/trace/strings.ts';
import { createGameView } from '../../src/client/platform/context.ts';
import { encodeActions, playActions, type TraceAction } from '../../src/shared/games/trace/definition.ts';
import {
  applyMove,
  availableMoves,
  type Direction,
  initialState,
  LEVEL_COUNT,
  levelToString,
  liveState,
  parseLevel,
} from '../../src/shared/games/trace/rules.ts';
import type { GameState } from '../../src/shared/platform/protocol.ts';
import { traceLevel, traceWin } from '../support/trace.ts';

const ME = 'player1';
const fr = TRACE_STRINGS.fr;
const spiral = parseLevel('S..../####./...../.####/.....');
if (!spiral) throw new Error('niveau de test invalide');

function view(overrides: Partial<GameState> = {}): GameView {
  const state: GameState = {
    players: [{ id: ME, name: 'Moi', created: 1, avatar: null }],
    progress: [],
    records: {},
    lockedUntil: {},
    ...overrides,
  };
  return createGameView(state, ME, 'fr');
}

const mount = (number = 1) => {
  const host = document.createElement('div');
  const level = traceLevel(number);
  const onProgress = vi.fn();
  const onWin = vi.fn();
  const unmount = mountTracePlay(host, { number, level, strings: fr, onProgress, onWin });
  return { host, level, onProgress, onWin, unmount };
};

const DIRECTION_KEYS: Record<Direction, string> = {
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
};

const press = (direction: Direction) =>
  window.dispatchEvent(new KeyboardEvent('keydown', { key: DIRECTION_KEYS[direction], bubbles: true }));

describe('jeu', () => {
  it('suit la campagne commune, avec le nombre de directions comme score', () => {
    expect(traceClient.definition.id).toBe('trace');
    expect(traceClient.icon).toEqual({ kind: 'emoji', emoji: '🐍' });
    expect(traceClient.name).toEqual({ fr: 'Tracé', zh: '轨迹' });
    expect(traceClient.formatValue?.(1, 'fr')).toBe('1 direction');
    expect(traceClient.formatValue?.(3, 'fr')).toBe('3 directions');
    expect(traceClient.formatValue?.(3, 'zh')).toBe('3 步');
    const v = view({
      records: {
        'c:1': [{ player: ME, value: 5, run: 'r1' }],
        'c:2': [{ player: ME, value: 7, run: 'r2' }],
      },
    });
    expect(traceClient.levelProgress(v, ME)).toEqual({ current: 3, unlocked: 3, total: LEVEL_COUNT });
    expect(traceClient.levelTile(1, v)).toEqual({
      key: 'c:1',
      label: '1',
      status: 'done',
      perfect: false,
      holders: [{ player: ME, name: 'Moi' }],
      recordPerfect: false,
    });
    expect(traceClient.levelTile(2, v)).toMatchObject({ status: 'done' });
    expect(traceClient.levelTile(3, v).status).toBe('open');
    expect(traceClient.levelTile(4, v).status).toBe('locked');
    expect(traceClient.keyLabel('c:5', 'zh')).toBe('第 5 关');
    expect(traceClient.nextKey('c:99', v)).toBe('c:100');
    expect(traceClient.nextKey('c:100', v)).toBeNull();
  });

  it('a les mêmes textes dans chaque langue', () => {
    expect(Object.keys(TRACE_STRINGS.zh).sort()).toEqual(Object.keys(fr).sort());
  });

  it('affiche le plateau, la trace et la flèche de la tête', () => {
    const host = document.createElement('div');
    renderBoard(host, spiral, initialState(spiral), { width: 343, strings: fr });
    expect(host.querySelectorAll('.tr-cell')).toHaveLength(25);
    expect(host.querySelectorAll('.tr-wall')).toHaveLength(8);
    expect(host.querySelectorAll('.tr-filled')).toHaveLength(1);
    expect(host.querySelector('.tr-head')?.textContent).toBe('•');
    expect(host.querySelector('.tr-board')?.getAttribute('aria-label')).toBe(fr.board);
    const after = applyMove(spiral, initialState(spiral), 'right');
    if (!after) throw new Error('coup attendu');
    renderBoard(host, spiral, after, { width: 343, strings: fr });
    expect(host.querySelectorAll('.tr-filled')).toHaveLength(5);
    expect(host.querySelector('.tr-head')?.textContent).toBe('→');
  });

  it('tient toujours dans la largeur disponible', () => {
    const side = cellSize(8, 343);
    expect(side).toBeGreaterThanOrEqual(26);
    expect(side * 8 + 12).toBeLessThanOrEqual(343);
    expect(cellSize(5, 343)).toBeLessThanOrEqual(54);
    expect(cellSize(8, 50)).toBe(26);
  });
});

describe('partie', () => {
  afterEach(() => vi.restoreAllMocks());

  it('signale le départ, sans boutons de direction, avec Recommencer et Annuler', () => {
    const { host, level, onProgress, unmount } = mount();
    expect(onProgress).toHaveBeenCalledWith({
      state: liveState(1, level, initialState(level)),
      value: 0,
      replay: '',
    });
    expect(host.querySelector('.counter')?.textContent).toBe(fr.moves(0));
    expect(host.querySelector('.tr-pad')).toBeNull();
    expect(host.querySelectorAll('.tr-dir')).toHaveLength(0);
    expect(host.querySelector('.tr-hint')?.textContent).toBe(fr.hint);
    expect([...host.querySelectorAll('.controls button')].map((button) => button.textContent)).toEqual([
      fr.restart,
      fr.undo,
    ]);
    expect(host.querySelector<HTMLButtonElement>('.controls button:last-child')?.disabled).toBe(true);
    unmount();
  });

  it('fait filer le serpent dans la direction donnée au clavier', () => {
    const { host, level, onProgress, unmount } = mount();
    const first = traceWin(1)[0];
    if (first?.type !== 'move') throw new Error('coup attendu');
    press(first.direction);
    const expected = applyMove(level, initialState(level), first.direction);
    if (!expected) throw new Error('coup impossible');
    expect(onProgress).toHaveBeenLastCalledWith({
      state: liveState(1, level, expected),
      value: 1,
      replay: encodeActions([first]),
    });
    expect(host.querySelector('.counter')?.textContent).toBe(fr.moves(1));
    expect(host.querySelector('.tr-head')?.textContent).not.toBe('•');
    unmount();
  });

  it('ignore une direction bloquée', () => {
    const host = document.createElement('div');
    const onProgress = vi.fn();
    const unmount = mountTracePlay(host, {
      number: 1,
      level: spiral,
      strings: fr,
      onProgress,
      onWin: vi.fn(),
    });
    const calls = onProgress.mock.calls.length;
    press('down');
    expect(onProgress).toHaveBeenCalledTimes(calls);
    expect(host.querySelector('.counter')?.textContent).toBe(fr.moves(0));
    unmount();
  });

  it('répond aux flèches du clavier et au glissement sur le plateau', () => {
    const keyboard = mount();
    const direction = availableMoves(keyboard.level, initialState(keyboard.level))[0];
    if (!direction) throw new Error('coup attendu');
    const replay = encodeActions([{ type: 'move', direction }]);
    press(direction);
    expect(keyboard.onProgress).toHaveBeenLastCalledWith(expect.objectContaining({ value: 1, replay }));
    keyboard.unmount();

    const swipe = mount();
    const table = swipe.host.querySelector<HTMLElement>('.board-host');
    if (!table) throw new Error('plateau absent');
    const pointer = (type: string, x: number, y: number) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y });
      Object.defineProperty(event, 'pointerId', { value: 1 });
      table.dispatchEvent(event);
    };
    const dx = direction === 'left' ? -70 : direction === 'right' ? 70 : 0;
    const dy = direction === 'up' ? -70 : direction === 'down' ? 70 : 0;
    pointer('pointerdown', 100, 100);
    pointer('pointerup', 100 + dx, 100 + dy);
    expect(swipe.onProgress).toHaveBeenLastCalledWith(expect.objectContaining({ value: 1, replay }));
    swipe.unmount();
  });

  it('déplace le trait en touchant une case, selon la direction dominante', () => {
    const open = parseLevel('S..../...../...../...../.....');
    const walledRight = parseLevel('S#.../...../...../...../.....');
    if (!open || !walledRight) throw new Error('niveau de test invalide');
    const tap = (level: typeof open, cell: number) => {
      const host = document.createElement('div');
      const onProgress = vi.fn();
      const unmount = mountTracePlay(host, {
        number: 1,
        level,
        strings: fr,
        onProgress,
        onWin: vi.fn(),
      });
      const target = host.querySelector<HTMLElement>(`[data-cell="${cell}"]`);
      const table = host.querySelector<HTMLElement>('.board-host');
      if (!target || !table) throw new Error('case absente');
      const pointer = (node: HTMLElement, type: string) => {
        const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: 100, clientY: 100 });
        Object.defineProperty(event, 'pointerId', { value: 1 });
        node.dispatchEvent(event);
      };
      pointer(target, 'pointerdown');
      pointer(table, 'pointerup');
      const calls = onProgress.mock.calls.length;
      const last = onProgress.mock.calls[calls - 1]?.[0] as { value: number; replay: string } | undefined;
      unmount();
      return last;
    };
    const replayOf = (direction: Direction) => encodeActions([{ type: 'move', direction }]);

    // Même ligne ou même colonne : la direction qui mène à la case.
    expect(tap(open, 2)).toEqual(expect.objectContaining({ value: 1, replay: replayOf('right') }));
    expect(tap(open, 10)).toEqual(expect.objectContaining({ value: 1, replay: replayOf('down') }));
    // Diagonale : l'axe le plus éloigné l'emporte.
    expect(tap(open, 11)).toEqual(expect.objectContaining({ value: 1, replay: replayOf('down') }));
    expect(tap(open, 8)).toEqual(expect.objectContaining({ value: 1, replay: replayOf('right') }));
    // Égalité des deux axes : rien si les deux directions sont jouables.
    expect(tap(open, 6)).toEqual(expect.objectContaining({ value: 0, replay: '' }));
    // Égalité : la seule direction jouable l'emporte.
    expect(tap(walledRight, 6)).toEqual(expect.objectContaining({ value: 1, replay: replayOf('down') }));
    // Direction dominante bloquée : l'autre axe jouable l'emporte.
    expect(tap(walledRight, 8)).toEqual(expect.objectContaining({ value: 1, replay: replayOf('down') }));
    // Même case : rien.
    expect(tap(open, 0)).toEqual(expect.objectContaining({ value: 0, replay: '' }));
  });

  it('annule le dernier pas avec la direction opposée', () => {
    const { host, level, onProgress, unmount } = mount();
    const first = availableMoves(level, initialState(level))[0];
    if (!first) throw new Error('coup attendu');
    const opposite = { up: 'down', down: 'up', left: 'right', right: 'left' } as const;
    press(first);
    press(opposite[first]);
    expect(onProgress).toHaveBeenLastCalledWith({
      state: liveState(1, level, initialState(level)),
      value: 0,
      replay: encodeActions([{ type: 'move', direction: first }, { type: 'undo' }]),
    });
    expect(host.querySelector<HTMLButtonElement>('.controls button:last-child')?.disabled).toBe(true);
    unmount();
  });

  it('annule la dernière direction et recommence depuis le départ', () => {
    const { host, level, onProgress, unmount } = mount();
    const direction = availableMoves(level, initialState(level))[0];
    if (!direction) throw new Error('coup attendu');
    press(direction);
    const undo = host.querySelector<HTMLButtonElement>('.controls button:last-child');
    expect(undo?.disabled).toBe(false);
    undo?.click();
    expect(onProgress).toHaveBeenLastCalledWith({
      state: liveState(1, level, initialState(level)),
      value: 0,
      replay: encodeActions([{ type: 'move', direction }, { type: 'undo' }]),
    });
    expect(undo?.disabled).toBe(true);
    press(direction);
    host.querySelector<HTMLButtonElement>('.controls button:first-child')?.click();
    expect(onProgress).toHaveBeenLastCalledWith({
      state: liveState(1, level, initialState(level)),
      value: 0,
      replay: '',
    });
    unmount();
  });

  it('gagne quand toutes les cases sont remplies, puis fige les commandes', () => {
    const { host, level, onWin, unmount } = mount();
    const win = traceWin(1);
    for (const action of win) {
      if (action.type === 'move') press(action.direction);
    }
    expect(onWin).toHaveBeenCalledWith(encodeActions(win));
    expect(host.querySelector('.board-host')?.classList.contains('solved')).toBe(true);
    expect(host.querySelectorAll('.tr-filled')).toHaveLength(level.openCount);
    const buttons = [...host.querySelectorAll<HTMLButtonElement>('.controls button')];
    expect(buttons.every((button) => button.disabled)).toBe(true);
    unmount();
  });

  it('reprend une partie en cours depuis son replay', () => {
    const host = document.createElement('div');
    const level = traceLevel(1);
    const first = traceWin(1)[0];
    if (first?.type !== 'move') throw new Error('coup attendu');
    const replay = encodeActions([first, { type: 'undo' }, first]);
    const onProgress = vi.fn();
    const unmount = mountTracePlay(host, {
      number: 1,
      level,
      resume: replay,
      strings: fr,
      onProgress,
      onWin: vi.fn(),
    });
    const expected = applyMove(level, initialState(level), first.direction);
    expect(onProgress).toHaveBeenLastCalledWith({
      state: liveState(1, level, expected ?? initialState(level)),
      value: 1,
      replay,
    });
    expect(host.querySelector<HTMLButtonElement>('.controls button:last-child')?.disabled).toBe(false);
    unmount();
  });
});

describe('aperçu et replay', () => {
  it("montre la trace de l'autre joueur et signale l'impasse", () => {
    const level = traceLevel(3);
    const start = initialState(level);
    const down = applyMove(level, start, 'down');
    const up = applyMove(level, start, 'up');
    if (!down || !up) throw new Error('coups attendus');
    const deadState = liveState(3, level, down);
    const mini = traceClient.renderLiveState(deadState);
    expect(mini).not.toBeNull();
    expect(mini?.querySelectorAll('.tr-cell')).toHaveLength(36);
    expect(mini?.querySelectorAll('.tr-filled')).toHaveLength(down.filledCount);
    expect(mini?.querySelector('.tr-head')?.textContent).toBe('↓');
    expect(traceClient.liveTag(deadState, 1, 'fr')).toBe('1 direction');
    expect(traceClient.liveStatus(liveState(3, level, start), 0)).toBe('start');
    expect(traceClient.liveStatus(liveState(3, level, up), 1)).toBe('far');
    expect(traceClient.liveStatus(deadState, 1)).toBe('stuck');
    const win = traceWin(3);
    const closeStates = playActions(level, win.slice(0, -2));
    const close = closeStates?.[closeStates.length - 1];
    if (!close) throw new Error('état proche attendu');
    expect(traceClient.liveStatus(liveState(3, level, close), 1)).toBe('close');
  });

  it('refuse un état en direct illisible ou incohérent avec le niveau', () => {
    expect(traceClient.renderLiveState('x')).toBeNull();
    expect(traceClient.liveStatus('x', 0)).toBeNull();
    const level = traceLevel(1);
    expect(traceClient.renderLiveState(liveState(1, level, initialState(level)))).not.toBeNull();
    // Départ non rempli : l'état ne correspond pas à une partie du niveau.
    expect(traceClient.renderLiveState('1:0:-:10000/00000/00000/00000/00000')).toBeNull();
  });

  it('rejoue le chemin final sans les directions annulées', () => {
    const level = traceLevel(1);
    const win = traceWin(1);
    const first = win[0];
    if (!first) throw new Error('coup attendu');
    const replay = encodeActions([first, { type: 'undo' }, ...win]);
    const host = document.createElement('div');
    const stop = mountTraceReplay(host, level, replay);
    const slider = host.querySelector<HTMLInputElement>('input[type="range"]');
    expect(slider?.max).toBe(String(win.length));
    expect(host.querySelector('.counter')).toBeNull();
    if (slider) {
      slider.value = String(win.length);
      slider.dispatchEvent(new Event('input'));
    }
    expect(host.querySelectorAll('.tr-filled')).toHaveLength(level.openCount);
    expect(host.querySelectorAll('.tr-head')).toHaveLength(1);
    expect(levelToString(level)).toContain('S');
    stop();
  });

  it('encode et décode le replay en gardant les directions', () => {
    const actions: TraceAction[] = [{ type: 'move', direction: 'right' }, { type: 'undo' }];
    expect(encodeActions(actions)).toBe('Ru');
    expect(playActions(spiral, [{ type: 'move', direction: 'right' }])).toHaveLength(2);
  });
});
