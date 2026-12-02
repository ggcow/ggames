// Partie de Fioles : sélection, versement, annulation, détection de victoire.
// Chaque action est mémorisée pour produire le replay envoyé au serveur.

import {
  decodeActions,
  encodeActions,
  type FiolesAction,
  playActions,
} from '../../../shared/games/fioles/definition.ts';
import {
  type Board,
  boardToString,
  canPour,
  cloneBoard,
  isSolved,
  isTubeDone,
  pour,
  type ReadonlyBoard,
} from '../../../shared/games/fioles/rules.ts';
import { countMoves } from '../../../shared/games/moves.ts';
import { frameBadge, frameButton, mountPuzzleFrame } from '../puzzle-frame.ts';
import { renderBoard, shake } from './board.ts';
import type { FiolesStrings } from './strings.ts';

export interface FiolesPlayOptions {
  start: ReadonlyBoard;
  /** Replay d'une partie en cours à reprendre. */
  resume?: string;
  strings: FiolesStrings;
  onProgress(update: { state: string; value: number; replay: string }): void;
  onWin(replay: string): void;
}

export function mountFiolesPlay(host: HTMLElement, options: FiolesPlayOptions): () => void {
  const { strings } = options;
  let board: Board = cloneBoard(options.start);
  let actions: FiolesAction[] = [];
  let history: Board[] = [];
  let selected = -1;
  let finished = false;

  if (options.resume) {
    const resumed = decodeActions(options.resume);
    const states = resumed ? playActions(cloneBoard(options.start), resumed) : null;
    const last = states?.[states.length - 1];
    if (resumed && states && last) {
      actions = resumed;
      board = last;
      resumed.forEach((action, index) => {
        if (action.type === 'undo') history.pop();
        else {
          const before = states[index];
          if (before) history.push(cloneBoard(before));
        }
      });
      finished = isSolved(board);
    }
  }

  const counter = frameBadge();
  const restart = frameButton(strings.restart, () => reset());
  const undo = frameButton(strings.undo, () => undoLast());
  const boardHost = mountPuzzleFrame(host, { badge: counter, buttons: [restart, undo] });

  const render = (arrived?: { tube: number; count: number }) => {
    counter.textContent = strings.moves(countMoves(actions));
    undo.disabled = history.length === 0 || finished;
    restart.disabled = finished;
    renderBoard(boardHost, board, {
      selected,
      ...(arrived ? { arrived } : {}),
      width: host.clientWidth || window.innerWidth,
      onTap: tap,
    });
  };

  const report = () =>
    options.onProgress({ state: boardToString(board), value: countMoves(actions), replay: encodeActions(actions) });

  const tap = (index: number, element: HTMLElement) => {
    if (finished) return;
    const tube = board[index];
    if (!tube) return;
    const canSelect = tube.length > 0 && !isTubeDone(tube);
    if (selected === -1) {
      selected = canSelect ? index : -1;
      return render();
    }
    if (selected === index) {
      selected = -1;
      return render();
    }
    const source = board[selected];
    if (source && canPour(source, tube)) {
      history.push(cloneBoard(board));
      const count = pour(board, selected, index);
      actions.push({ type: 'pour', from: selected, to: index });
      selected = -1;
      finished = isSolved(board);
      render({ tube: index, count });
      report();
      if (finished) options.onWin(encodeActions(actions));
      return;
    }
    if (canSelect) {
      selected = index;
      return render();
    }
    shake(element);
  };

  const undoLast = () => {
    const previous = history.pop();
    if (!previous || finished) return;
    board = previous;
    actions.push({ type: 'undo' });
    selected = -1;
    render();
    report();
  };

  const reset = () => {
    board = cloneBoard(options.start);
    actions = [];
    history = [];
    selected = -1;
    finished = false;
    render();
    report();
  };

  const onResize = () => render();
  window.addEventListener('resize', onResize);
  render();
  report();
  return () => window.removeEventListener('resize', onResize);
}
