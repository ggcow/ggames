// Partie de Nonogrammes : un toucher fait passer une case de vide à noire, de noire à croisée, puis de croisée
// à vide. La grille est gagnée quand les cases noircies sont exactement celles du motif. Les touchers et les
// annulations forment le replay envoyé au serveur.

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
    render();
    report();
    if (won) options.onWin(encodeActions(actions));
  };

  const tap = (cell: number) => {
    if (finished || cell < 0 || cell >= cells.length) return;
    apply(cell, nextCell(cells[cell] ?? 0), { type: 'tap', cell });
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
  window.addEventListener('resize', onResize);
  render();
  report();
  return () => window.removeEventListener('resize', onResize);
}
