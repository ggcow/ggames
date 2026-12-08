// Partie de Pandas : un toucher met ou enlève une croix pour écarter une case, et glisser le doigt en met sur
// chaque case parcourue ; un triple toucher (ou un triple clic) tente d'y poser un panda. Sur une case de la
// solution, le panda reste ; ailleurs, la tentative perd la partie. Les tentatives forment le replay envoyé au
// serveur ; les croix restent sur l'écran.

import {
  attempt,
  decodeActions,
  encodeActions,
  isLost,
  LOSS_COOLDOWN_MS,
  type PandasState,
  playActions,
  solutionOf,
} from '../../../shared/games/pandas/definition.ts';
import { type Grid, isSolved, liveState } from '../../../shared/games/pandas/rules.ts';
import { h } from '../../platform/dom.ts';
import { minutesLeft } from '../../platform/level-grid.ts';
import { frameButton, mountPuzzleFrame } from '../puzzle-frame.ts';
import { bindGridInput, renderGrid } from './board.ts';
import type { PandasStrings } from './strings.ts';

export interface PandasPlayOptions {
  grid: Grid;
  /** Replay d'une partie en cours à reprendre. */
  resume?: string;
  /** Croix de repérage d'une partie à reprendre, hors replay. */
  memo?: string;
  strings: PandasStrings;
  onProgress(update: { state: string; value: number; replay: string; memo?: string }): void;
  onWin(replay: string): void;
  onLose(replay: string): void;
}

const START: PandasState = { pandas: [], misses: [] };

/**
 * Croix de repérage d'un écran : cases en décimal, séparées par un point, dans l'ordre croissant. Elles ne font
 * pas partie du replay : ce format sert seulement à retrouver l'écran d'une partie reprise.
 */
export const encodeMarks = (marks: ReadonlySet<number>): string => [...marks].sort((a, b) => a - b).join('.');

export function decodeMarks(text: string): Set<number> {
  if (text === '') return new Set();
  return /^\d+(\.\d+)*$/.test(text) ? new Set(text.split('.').map(Number)) : new Set();
}

export function mountPandasPlay(host: HTMLElement, options: PandasPlayOptions): () => void {
  const { grid, strings } = options;
  const solution = solutionOf(grid);
  let state = START;
  let marks = new Set<number>();
  let cells: number[] = [];
  let missed: number | undefined;
  let finished = false;

  if (options.resume) {
    const resumed = decodeActions(options.resume);
    const states = resumed ? playActions(grid, resumed) : null;
    const last = states?.[states.length - 1];
    // Une partie perdue n'a rien à reprendre : le serveur ne conserve que celles encore en cours.
    if (resumed && last && !isLost(last)) {
      cells = resumed;
      state = last;
    }
  }

  if (options.memo !== undefined) {
    const savedMarks = decodeMarks(options.memo);
    for (const mark of savedMarks) {
      if (mark < 0 || mark >= grid.size * grid.size || state.pandas.includes(mark) || state.misses.includes(mark)) {
        savedMarks.delete(mark);
      }
    }
    marks = savedMarks;
  }

  const restart = frameButton(strings.restart, () => reset());
  const table = mountPuzzleFrame(host, { buttons: [restart] });
  host.append(h('p', { class: 'pd-hint' }, strings.hint(minutesLeft(LOSS_COOLDOWN_MS))));

  const render = () => {
    restart.disabled = finished;
    renderGrid(table, grid, state.pandas, {
      width: (host.clientWidth || window.innerWidth) - 16,
      marks,
      misses: state.misses,
      ...(missed === undefined ? {} : { missed }),
      strings,
    });
    table.classList.toggle('solved', isSolved(grid, state.pandas));
  };

  const report = () => {
    const memo = encodeMarks(marks);
    options.onProgress({
      state: liveState(grid, state.pandas, state.misses.length),
      value: cells.length,
      replay: encodeActions(cells),
      ...(memo === '' ? {} : { memo }),
    });
  };

  /** Met ou enlève la croix d'une case encore libre. */
  const setMark = (cell: number, marked: boolean) => {
    if (finished || state.pandas.includes(cell) || state.misses.includes(cell)) return;
    if (marks.has(cell) === marked) return;
    if (marked) marks.add(cell);
    else marks.delete(cell);
    missed = undefined;
    render();
    report();
  };

  /** Tente de poser un panda : il reste s'il est bien placé, sinon la case est marquée en erreur. */
  const tryPanda = (cell: number) => {
    if (finished) return;
    const next = attempt(grid, solution, state, cell);
    if (!next) return;
    missed = next.misses.length > state.misses.length ? cell : undefined;
    state = next;
    marks.delete(cell);
    cells.push(cell);
    const won = isSolved(grid, state.pandas);
    finished = won || isLost(state);
    render();
    report();
    if (won) options.onWin(encodeActions(cells));
    else if (finished) options.onLose(encodeActions(cells));
  };

  const unbind = bindGridInput(table, { isMarked: (cell) => marks.has(cell), setMark, attempt: tryPanda });

  const reset = () => {
    state = START;
    marks = new Set();
    cells = [];
    missed = undefined;
    finished = false;
    render();
    report();
  };

  const onResize = () => render();
  window.addEventListener('resize', onResize);
  render();
  report();
  return () => {
    unbind();
    window.removeEventListener('resize', onResize);
  };
}
