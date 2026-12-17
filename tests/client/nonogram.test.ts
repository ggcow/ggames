import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameView } from '../../src/client/games/client-game.ts';
import { cellSize, renderBoard, renderMiniBoard } from '../../src/client/games/nonogram/board.ts';
import { nonogramClient } from '../../src/client/games/nonogram/index.ts';
import { mountNonogramPlay } from '../../src/client/games/nonogram/play.ts';
import { mountNonogramReplay } from '../../src/client/games/nonogram/replay.ts';
import { nonogramStatus } from '../../src/client/games/nonogram/status.ts';
import { NONOGRAM_STRINGS } from '../../src/client/games/nonogram/strings.ts';
import { createGameView } from '../../src/client/platform/context.ts';
import {
  decodeActions,
  encodeActions,
  type NonogramAction,
  playActions,
} from '../../src/shared/games/nonogram/definition.ts';
import { emptyCells, LEVEL_COUNT, liveState, parseLiveState } from '../../src/shared/games/nonogram/rules.ts';
import type { GameState } from '../../src/shared/platform/protocol.ts';
import { nonogramLevel, nonogramSolution, nonogramWin, nonogramWinReplay } from '../support/nonogram.ts';

const ME = 'player1';
const fr = NONOGRAM_STRINGS.fr;
const level = nonogramLevel(1);
const solution = nonogramSolution(level);
const black = solution[0] ?? 0;
const blackCell = `Ligne ${Math.floor(black / level.size) + 1}, colonne ${(black % level.size) + 1}`;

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

const cells = (host: HTMLElement) => [...host.querySelectorAll<HTMLButtonElement>('.ng-cell')];

const mount = () => {
  const host = document.createElement('div');
  const onProgress = vi.fn();
  const onWin = vi.fn();
  const unmount = mountNonogramPlay(host, { level, strings: fr, onProgress, onWin });
  return { host, onProgress, onWin, unmount };
};

describe('jeu', () => {
  it('suit la campagne commune, sans score : ni diamant ni record sur les cases', () => {
    expect(nonogramClient.definition.id).toBe('nonogram');
    expect(nonogramClient.icon).toEqual({ kind: 'emoji', emoji: '🧩' });
    expect(nonogramClient.name).toEqual({ fr: 'Nonogrammes', zh: '数织' });
    expect(nonogramClient.formatValue).toBeNull();
    const v = view({
      records: {
        'c:1': [{ player: ME, value: 0, run: 'r1' }],
        'c:2': [{ player: ME, value: 3, run: 'r2' }],
      },
    });
    expect(nonogramClient.levelProgress(v, ME)).toEqual({ current: 3, unlocked: 3, total: LEVEL_COUNT });
    expect(nonogramClient.levelTile(1, v)).toEqual({
      key: 'c:1',
      label: '1',
      status: 'done',
      perfect: false,
      holders: [],
      recordPerfect: false,
    });
    expect(nonogramClient.levelTile(2, v)).toMatchObject({ status: 'done', perfect: false });
    expect(nonogramClient.levelTile(3, v).status).toBe('open');
    expect(nonogramClient.levelTile(4, v).status).toBe('locked');
    expect(nonogramClient.keyLabel('c:5', 'zh')).toBe('第 5 关');
    expect(nonogramClient.nextKey('c:119', v)).toBe('c:120');
    expect(nonogramClient.nextKey('c:120', v)).toBeNull();
  });

  it('a les mêmes textes dans chaque langue', () => {
    expect(Object.keys(NONOGRAM_STRINGS.zh).sort()).toEqual(Object.keys(fr).sort());
  });

  it('affiche la grille et ses indices', () => {
    const host = document.createElement('div');
    renderBoard(host, level, emptyCells(level), { width: 343 });
    expect(host.querySelectorAll('.ng-cell')).toHaveLength(level.size * level.size);
    expect(host.querySelectorAll('.ng-col-clue')).toHaveLength(level.size);
    expect(host.querySelectorAll('.ng-row-clue')).toHaveLength(level.size);
    expect(host.querySelector('.ng-board')?.getAttribute('style')).toContain('--cs');
  });

  it('tient toujours dans la largeur disponible', () => {
    const side = cellSize(10, 343);
    expect(side).toBeGreaterThanOrEqual(18);
    expect(side * (10 + 2.4)).toBeLessThanOrEqual(343);
    expect(cellSize(5, 343)).toBeLessThanOrEqual(40);
    expect(cellSize(5, 50)).toBe(18);
  });
});

describe('partie', () => {
  afterEach(() => vi.restoreAllMocks());

  it('signale la grille vide dès le montage, avec Recommencer et Annuler', () => {
    const { host, onProgress } = mount();
    expect(onProgress).toHaveBeenCalledWith({
      state: liveState(level, emptyCells(level)),
      value: 0,
      replay: '',
    });
    expect(host.querySelector('.counter')).toBeNull();
    expect([...host.querySelectorAll('.controls button')].map((button) => button.textContent)).toEqual([
      fr.restart,
      fr.undo,
    ]);
    expect(host.querySelector<HTMLButtonElement>('.controls button:last-child')?.disabled).toBe(true);
  });

  it('fait tourner une case au toucher, sans score', () => {
    const { host, onProgress } = mount();
    const target = cells(host)[black];
    target?.click();
    expect(cells(host)[black]?.classList.contains('ng-black')).toBe(true);
    expect(cells(host)[black]?.getAttribute('aria-label')).toBe(`${blackCell}, noire`);
    expect(onProgress).toHaveBeenLastCalledWith({
      state: liveState(level, Object.assign(emptyCells(level), { [black]: 1 })),
      value: 0,
      replay: String(black),
    });
    cells(host)[black]?.click();
    expect(cells(host)[black]?.classList.contains('ng-crossed')).toBe(true);
    expect(cells(host)[black]?.textContent).toBe('✕');
    expect(cells(host)[black]?.getAttribute('aria-label')).toBe(`${blackCell}, croisée`);
    expect(host.querySelector('.counter')).toBeNull();
    cells(host)[black]?.click();
    expect(cells(host)[black]?.classList.contains('ng-empty')).toBe(true);
    expect(host.querySelector('.counter')).toBeNull();
  });

  it('met une croix au clic droit, l’enlève au clic droit suivant et remplace une case noire', () => {
    const { host, onProgress } = mount();
    const rightClick = () => {
      const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      cells(host)[black]?.dispatchEvent(event);
      return event;
    };
    const event = rightClick();
    expect(event.defaultPrevented).toBe(true);
    expect(cells(host)[black]?.classList.contains('ng-crossed')).toBe(true);
    expect(onProgress).toHaveBeenLastCalledWith({
      state: liveState(level, Object.assign(emptyCells(level), { [black]: 2 })),
      value: 0,
      replay: encodeActions([{ type: 'cross', cell: black }]),
    });
    rightClick();
    expect(cells(host)[black]?.classList.contains('ng-empty')).toBe(true);
    cells(host)[black]?.click();
    expect(cells(host)[black]?.classList.contains('ng-black')).toBe(true);
    rightClick();
    expect(cells(host)[black]?.classList.contains('ng-crossed')).toBe(true);
  });

  it('peint toutes les cases parcourues en glissant, sans double toucher au clic final', () => {
    const { host, onProgress } = mount();
    const whiteCells = level.solution.flatMap((filled, cell) => (filled ? [] : [cell]));
    const passed = whiteCells.slice(0, 3);
    vi.spyOn(document, 'elementFromPoint').mockReturnValue(null);
    const pointer = (type: string, cell: number) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 });
      Object.defineProperty(event, 'pointerId', { value: 1 });
      cells(host)[cell]?.dispatchEvent(event);
    };
    pointer('pointerdown', passed[0] ?? 0);
    pointer('pointermove', passed[1] ?? 0);
    pointer('pointermove', passed[2] ?? 0);
    pointer('pointerup', passed[2] ?? 0);
    for (const cell of passed) expect(cells(host)[cell]?.classList.contains('ng-black')).toBe(true);
    const clickEvent = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 });
    cells(host)[passed[0] ?? 0]?.dispatchEvent(clickEvent);
    expect(cells(host)[passed[0] ?? 0]?.classList.contains('ng-black')).toBe(true);
    expect(onProgress).toHaveBeenLastCalledWith({
      state: liveState(
        level,
        Object.assign(emptyCells(level), { [passed[0] ?? 0]: 1, [passed[1] ?? 0]: 1, [passed[2] ?? 0]: 1 }),
      ),
      value: 0,
      replay: encodeActions(passed.map((cell) => ({ type: 'tap', cell }))),
    });
  });

  it('glisse des croix en partant d’une case noire', () => {
    const { host, onProgress } = mount();
    const white = level.solution.indexOf(false);
    cells(host)[black]?.click();
    vi.spyOn(document, 'elementFromPoint').mockReturnValue(null);
    const pointer = (type: string, cell: number) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 });
      Object.defineProperty(event, 'pointerId', { value: 2 });
      cells(host)[cell]?.dispatchEvent(event);
    };
    pointer('pointerdown', black);
    pointer('pointermove', white);
    pointer('pointerup', white);
    expect(cells(host)[black]?.classList.contains('ng-crossed')).toBe(true);
    expect(cells(host)[white]?.classList.contains('ng-crossed')).toBe(true);
    expect(onProgress).toHaveBeenLastCalledWith({
      state: liveState(level, Object.assign(emptyCells(level), { [black]: 2, [white]: 2 })),
      value: 0,
      replay: encodeActions([
        { type: 'tap', cell: black },
        { type: 'tap', cell: black },
        { type: 'tap', cell: white },
        { type: 'tap', cell: white },
      ]),
    });
  });

  it('annule le dernier coup', () => {
    const { host, onProgress } = mount();
    cells(host)[black]?.click();
    cells(host)[black]?.click();
    const undo = host.querySelector<HTMLButtonElement>('.controls button:last-child');
    expect(undo?.disabled).toBe(false);
    undo?.click();
    expect(cells(host)[black]?.classList.contains('ng-black')).toBe(true);
    expect(onProgress).toHaveBeenLastCalledWith({
      state: liveState(level, Object.assign(emptyCells(level), { [black]: 1 })),
      value: 0,
      replay: encodeActions([{ type: 'tap', cell: black }, { type: 'tap', cell: black }, { type: 'undo' }]),
    });
  });

  it('gagne quand toutes les cases noires sont noircies, puis fige les boutons', () => {
    const { host, onWin } = mount();
    for (const cell of solution) cells(host)[cell]?.click();
    expect(onWin).toHaveBeenCalledWith(nonogramWinReplay(1));
    expect(host.querySelector('.board-host')?.classList.contains('solved')).toBe(true);
    expect([...host.querySelectorAll<HTMLButtonElement>('.controls button')].map((button) => button.disabled)).toEqual([
      true,
      true,
    ]);
  });

  it('recommence depuis une grille vide', () => {
    const { host, onProgress } = mount();
    cells(host)[black]?.click();
    host.querySelector<HTMLButtonElement>('.controls button:first-child')?.click();
    expect(host.querySelector('.counter')).toBeNull();
    expect(cells(host)[black]?.classList.contains('ng-empty')).toBe(true);
    expect(onProgress).toHaveBeenLastCalledWith({
      state: liveState(level, emptyCells(level)),
      value: 0,
      replay: '',
    });
  });

  it('reprend une partie en cours depuis son replay', () => {
    const host = document.createElement('div');
    const replay = encodeActions([{ type: 'tap', cell: black }, { type: 'tap', cell: black }, { type: 'undo' }]);
    const onProgress = vi.fn();
    const unmount = mountNonogramPlay(host, {
      level,
      resume: replay,
      strings: fr,
      onProgress,
      onWin: vi.fn(),
    });
    expect(cells(host)[black]?.classList.contains('ng-black')).toBe(true);
    expect(onProgress).toHaveBeenLastCalledWith(expect.objectContaining({ value: 0, replay }));
    expect(host.querySelector<HTMLButtonElement>('.controls button:last-child')?.disabled).toBe(false);
    unmount();
  });
});

describe('aperçu et replay', () => {
  it('montre les cases de l’autre joueur, sans score', () => {
    const state = liveState(level, Object.assign(emptyCells(level), { [black]: 2 }));
    const live = parseLiveState(state);
    expect(live).not.toBeNull();
    const mini = renderMiniBoard(live ?? { size: 5, cells: [] });
    expect(mini.querySelectorAll('.ng-mini-cell')).toHaveLength(25);
    expect(mini.querySelectorAll('.ng-crossed')).toHaveLength(1);
    expect(nonogramClient.renderLiveState(state)).not.toBeNull();
    expect(nonogramClient.renderLiveState('x')).toBeNull();
    expect(nonogramClient.liveTag(state, 2, 'fr')).toBeNull();
    expect(nonogramClient.liveStatus(liveState(level, emptyCells(level)), 0)).toBe('start');
    expect(nonogramClient.liveStatus(state, 0)).toBe('far');
    expect(nonogramClient.liveStatus('x', 0)).toBeNull();
    expect(nonogramStatus({ size: 5, cells: emptyCells(level) })).toBe('start');
    expect(nonogramStatus(live ?? { size: 5, cells: [] })).toBe('far');
  });

  it('rejoue le chemin final sans les coups annulés', () => {
    const white = level.solution.findIndex((filled) => !filled);
    if (white < 0) throw new Error('case blanche attendue');
    const actions: NonogramAction[] = [
      { type: 'tap', cell: black },
      { type: 'tap', cell: white },
      { type: 'undo' },
      ...nonogramWin(1).slice(1),
    ];
    const host = document.createElement('div');
    const stop = mountNonogramReplay(host, level, encodeActions(actions));
    const slider = host.querySelector<HTMLInputElement>('input[type="range"]');
    const finalIndex = solution.length;
    expect(slider?.max).toBe(String(finalIndex));
    expect(host.querySelector('.counter')).toBeNull();
    if (slider) {
      slider.value = String(finalIndex);
      slider.dispatchEvent(new Event('input'));
    }
    const rendered = [...host.querySelectorAll('.ng-cell')];
    expect(rendered.filter((cell) => cell.classList.contains('ng-black'))).toHaveLength(solution.length);
    expect(rendered[white]?.classList.contains('ng-black')).toBe(false);
    stop();
  });

  it('garde le replay valide même si le replay contient une annulation', () => {
    const actions: NonogramAction[] = [{ type: 'tap', cell: black }, { type: 'tap', cell: black }, { type: 'undo' }];
    const decoded = decodeActions(encodeActions(actions));
    expect(decoded).toEqual(actions);
    if (!decoded) throw new Error('replay illisible');
    expect(playActions(level, decoded)?.at(-1)?.[black]).toBe(1);
  });
});
