// Partie de Nonogrammes : un toucher fait passer une case de vide à noire, de noire à croisée, puis de croisée
// à vide. Un glissement applique le même changement à toutes les cases parcourues. La grille est gagnée quand
// les cases noircies sont exactement celles du motif. Les touchers et les annulations forment le replay envoyé
// au serveur.

import {
  decodeActions,
  encodeActions,
  type NonogramAction,
  playActions,
} from '../../../shared/games/nonogram/definition.ts';
import {
  type Cell,
  emptyCells,
  isSolved,
  type Level,
  liveState,
  nextCell,
} from '../../../shared/games/nonogram/rules.ts';
import { h } from '../../platform/dom.ts';
import { frameButton, mountPuzzleFrame } from '../puzzle-frame.ts';
import { renderBoard } from './board.ts';
import type { NonogramStrings } from './strings.ts';

export interface NonogramPlayOptions {
  level: Level;
  /** Replay d'une partie en cours à reprendre. */
  resume?: string;
  strings: NonogramStrings;
  onProgress(update: { state: string; value: number; replay: string }): void;
  onWin(replay: string): void;
}

export function mountNonogramPlay(host: HTMLElement, options: NonogramPlayOptions): () => void {
  const { level, strings } = options;
  let cells: Cell[] = emptyCells(level);
  let actions: NonogramAction[] = [];
  let history: Cell[][] = [];
  let finished = false;
  let solved = false;
  let drag: { pointerId: number; target: Cell; visited: Set<number> } | null = null;

  if (options.resume) {
    const resumed = decodeActions(options.resume);
    const states = resumed ? playActions(level, resumed) : null;
    const last = states?.[states.length - 1];
    if (resumed && states && last) {
      actions = resumed;
      cells = last;
      resumed.forEach((action, index) => {
        if (action.type === 'undo') history.pop();
        else {
          const before = states[index];
          if (before) history.push(before);
        }
      });
      finished = isSolved(level, cells);
    }
  }

  const restart = frameButton(strings.restart, () => reset());
  const undo = frameButton(strings.undo, () => undoLast());
  const boardHost = mountPuzzleFrame(host, { buttons: [restart, undo] });
  host.append(h('p', { class: 'ng-hint' }, strings.hint, h('br'), strings.hintClue));

  const render = () => {
    undo.disabled = history.length === 0 || finished;
    restart.disabled = finished;
    renderBoard(boardHost, level, cells, {
      width: (host.clientWidth || window.innerWidth) - 16,
      strings,
      onTap: tap,
      onCross: cross,
    });
    boardHost.classList.toggle('solved', solved);
  };

  // Pas de score : seule la réussite compte.
  const report = () => options.onProgress({ state: liveState(level, cells), value: 0, replay: encodeActions(actions) });

  const complete = (won: boolean) => {
    render();
    report();
    if (won) options.onWin(encodeActions(actions));
  };

  /** Applique le nouvel état d'une case, l'ajoute au replay et termine la partie si la grille est résolue. */
  const apply = (cell: number, next: Cell, action: NonogramAction) => {
    if (finished || cell < 0 || cell >= cells.length) return;
    history.push([...cells]);
    cells[cell] = next;
    actions.push(action);
    const won = isSolved(level, cells);
    if (won) {
      finished = true;
      solved = true;
    }
    complete(won);
  };

  /** Peint une case jusqu'à l'état `target`, un toucher par étape ; vrai si la case a changé. */
  const paint = (cell: number, target: Cell): boolean => {
    if (finished || cell < 0 || cell >= cells.length) return false;
    let changed = false;
    for (let step = 0; step < 3 && cells[cell] !== target; step++) {
      history.push([...cells]);
      cells[cell] = nextCell(cells[cell] ?? 0);
      actions.push({ type: 'tap', cell });
      changed = true;
      if (isSolved(level, cells)) {
        finished = true;
        solved = true;
        break;
      }
    }
    return changed;
  };

  const paintAndReport = (cell: number, target: Cell) => {
    if (!paint(cell, target)) return;
    const won = finished;
    complete(won);
    if (won) drag = null;
  };

  const tap = (cell: number, event?: MouseEvent) => {
    // Un clic réel suit le pointerdown qui a déjà peint la case ; le clavier et les tests ont detail 0.
    if (event && event.detail > 0) return;
    if (finished || cell < 0 || cell >= cells.length) return;
    apply(cell, nextCell(cells[cell] ?? 0), { type: 'tap', cell });
  };

  const cellAt = (event: PointerEvent): number | null => {
    const fromPoint =
      typeof document.elementFromPoint === 'function' ? document.elementFromPoint(event.clientX, event.clientY) : null;
    const element =
      fromPoint?.closest<HTMLElement>('[data-cell]') ??
      (event.target instanceof Element ? event.target.closest<HTMLElement>('[data-cell]') : null);
    if (!element || !boardHost.contains(element)) return null;
    const cell = Number(element.dataset['cell']);
    return Number.isInteger(cell) ? cell : null;
  };

  const onPointerDown = (event: PointerEvent) => {
    if (finished || drag || event.button !== 0) return;
    const cell = cellAt(event);
    if (cell === null) return;
    event.preventDefault();
    drag = {
      pointerId: event.pointerId ?? 0,
      target: nextCell(cells[cell] ?? 0),
      visited: new Set([cell]),
    };
    paintAndReport(cell, drag.target);
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointerId || finished) return;
    const cell = cellAt(event);
    if (cell === null || drag.visited.has(cell)) return;
    drag.visited.add(cell);
    paintAndReport(cell, drag.target);
  };

  const onPointerUp = (event: PointerEvent) => {
    if (drag && event.pointerId === drag.pointerId) drag = null;
  };

  /** Clic droit : met une croix (ou l'enlève) ; sur une case noire, la croix remplace le noir. */
  const cross = (cell: number) => {
    if (finished || cell < 0 || cell >= cells.length) return;
    apply(cell, cells[cell] === 2 ? 0 : 2, { type: 'cross', cell });
  };

  const undoLast = () => {
    const previous = history.pop();
    if (!previous || finished) return;
    cells = previous;
    actions.push({ type: 'undo' });
    render();
    report();
  };

  const reset = () => {
    if (finished) return;
    cells = emptyCells(level);
    actions = [];
    history = [];
    solved = false;
    render();
    report();
  };

  const onResize = () => render();
  boardHost.addEventListener('pointerdown', onPointerDown);
  boardHost.addEventListener('pointermove', onPointerMove);
  boardHost.addEventListener('pointerup', onPointerUp);
  boardHost.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('resize', onResize);
  render();
  report();
  return () => {
    boardHost.removeEventListener('pointerdown', onPointerDown);
    boardHost.removeEventListener('pointermove', onPointerMove);
    boardHost.removeEventListener('pointerup', onPointerUp);
    boardHost.removeEventListener('pointercancel', onPointerUp);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    window.removeEventListener('resize', onResize);
  };
}
