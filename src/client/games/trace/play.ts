// Partie de Tracé : chaque direction fait filer le serpent jusqu'au premier obstacle, mur ou morceau de sa trace.
// La grille est gagnée quand toutes les cases jouables sont remplies. Les directions et les annulations forment le
// replay envoyé au serveur.

import { countMoves } from '../../../shared/games/moves.ts';
import { decodeActions, encodeActions, playActions, type TraceAction } from '../../../shared/games/trace/definition.ts';
import {
  applyMove,
  type Direction,
  initialState,
  isSolved,
  type Level,
  liveState,
  type TraceState,
} from '../../../shared/games/trace/rules.ts';
import { h } from '../../platform/dom.ts';
import { frameBadge, frameButton, mountPuzzleFrame } from '../puzzle-frame.ts';
import { renderBoard } from './board.ts';
import type { TraceStrings } from './strings.ts';

export interface TracePlayOptions {
  /** Numéro du niveau dans la campagne, pour l'état diffusé en direct. */
  number: number;
  level: Level;
  /** Replay d'une partie en cours à reprendre. */
  resume?: string;
  strings: TraceStrings;
  onProgress(update: { state: string; value: number; replay: string }): void;
  onWin(replay: string): void;
}

const KEY_DIRECTIONS: Record<string, Direction> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
};

/** Direction opposée : la donner après un pas annule ce pas, comme Annuler. */
const OPPOSITE: Record<Direction, Direction> = { up: 'down', down: 'up', left: 'right', right: 'left' };

/** Distance minimale d'un glissement sur le plateau, en pixels. */
const SWIPE_MIN = 24;

export function mountTracePlay(host: HTMLElement, options: TracePlayOptions): () => void {
  const { level, strings } = options;
  let state = initialState(level);
  let actions: TraceAction[] = [];
  let history: TraceState[] = [];
  let finished = false;
  let solved = false;
  let swipe: { pointerId: number; x: number; y: number; cell: number } | null = null;

  if (options.resume) {
    const resumed = decodeActions(options.resume);
    const states = resumed ? playActions(level, resumed) : null;
    const last = states?.[states.length - 1];
    if (resumed && states && last) {
      actions = resumed;
      state = last;
      resumed.forEach((action, index) => {
        if (action.type === 'undo') history.pop();
        else {
          const before = states[index];
          if (before) history.push(before);
        }
      });
      finished = isSolved(level, state);
    }
  }

  const counter = frameBadge();
  const restart = frameButton(strings.restart, () => reset());
  const undo = frameButton(strings.undo, () => undoLast());
  const table = mountPuzzleFrame(host, { badge: counter, buttons: [restart, undo] });
  host.append(h('p', { class: 'tr-hint' }, strings.hint));

  const render = () => {
    counter.textContent = strings.moves(countMoves(actions));
    undo.disabled = history.length === 0 || finished;
    restart.disabled = finished;
    renderBoard(table, level, state, {
      width: (host.clientWidth || window.innerWidth) - 16,
      strings,
    });
    table.classList.toggle('solved', solved);
  };

  // Le score est le nombre de directions jouées.
  const report = () =>
    options.onProgress({
      state: liveState(options.number, level, state),
      value: countMoves(actions),
      replay: encodeActions(actions),
    });

  const move = (direction: Direction) => {
    if (finished) return;
    if (state.last !== null && OPPOSITE[state.last] === direction) {
      undoLast();
      return;
    }
    const next = applyMove(level, state, direction);
    if (!next) return;
    history.push(state);
    state = next;
    actions.push({ type: 'move', direction });
    finished = isSolved(level, state);
    if (finished) solved = true;
    render();
    report();
    if (finished) options.onWin(encodeActions(actions));
  };

  const undoLast = () => {
    const previous = history.pop();
    if (!previous || finished) return;
    state = previous;
    actions.push({ type: 'undo' });
    render();
    report();
  };

  const reset = () => {
    if (finished) return;
    state = initialState(level);
    actions = [];
    history = [];
    solved = false;
    render();
    report();
  };

  // Toucher une case donne la direction dominante vers elle : axe le plus éloigné, égalité sans direction
  // jouable = rien. Une direction bloquée cède la place à l'autre axe s'il est jouable.
  const directionToCell = (cell: number): Direction | null => {
    if (!Number.isInteger(cell) || cell < 0 || cell >= level.size * level.size) return null;
    const headRow = Math.floor(state.head / level.size);
    const headColumn = state.head % level.size;
    const row = Math.floor(cell / level.size);
    const column = cell % level.size;
    const rowDiff = row - headRow;
    const columnDiff = column - headColumn;
    const vertical: Direction | null = rowDiff === 0 ? null : rowDiff > 0 ? 'down' : 'up';
    const horizontal: Direction | null = columnDiff === 0 ? null : columnDiff > 0 ? 'right' : 'left';
    if (!vertical) return horizontal;
    if (!horizontal) return vertical;
    const playable = (direction: Direction) => applyMove(level, state, direction) !== null;
    if (Math.abs(rowDiff) > Math.abs(columnDiff))
      return playable(vertical) ? vertical : playable(horizontal) ? horizontal : null;
    if (Math.abs(columnDiff) > Math.abs(rowDiff))
      return playable(horizontal) ? horizontal : playable(vertical) ? vertical : null;
    const verticalOk = playable(vertical);
    const horizontalOk = playable(horizontal);
    if (verticalOk === horizontalOk) return null;
    return verticalOk ? vertical : horizontal;
  };

  const onPointerDown = (event: PointerEvent) => {
    if (finished || event.button !== 0) return;
    event.preventDefault();
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-cell]') : null;
    const cell = target ? Number(target.dataset['cell']) : Number.NaN;
    swipe = { pointerId: event.pointerId ?? 0, x: event.clientX, y: event.clientY, cell };
  };

  const onPointerUp = (event: PointerEvent) => {
    if (!swipe || event.pointerId !== swipe.pointerId) return;
    const dx = event.clientX - swipe.x;
    const dy = event.clientY - swipe.y;
    const { cell } = swipe;
    swipe = null;
    if (Math.max(Math.abs(dx), Math.abs(dy)) >= SWIPE_MIN) {
      if (Math.abs(dx) > Math.abs(dy)) move(dx > 0 ? 'right' : 'left');
      else move(dy > 0 ? 'down' : 'up');
      return;
    }
    const direction = directionToCell(cell);
    if (direction) move(direction);
  };

  const onPointerCancel = (event: PointerEvent) => {
    if (swipe && event.pointerId === swipe.pointerId) swipe = null;
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    const direction = KEY_DIRECTIONS[event.key];
    if (!direction) return;
    event.preventDefault();
    move(direction);
  };

  const onResize = () => render();
  table.addEventListener('pointerdown', onPointerDown);
  table.addEventListener('pointerup', onPointerUp);
  table.addEventListener('pointercancel', onPointerCancel);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', onResize);
  render();
  report();
  return () => {
    table.removeEventListener('pointerdown', onPointerDown);
    table.removeEventListener('pointerup', onPointerUp);
    table.removeEventListener('pointercancel', onPointerCancel);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('resize', onResize);
  };
}
