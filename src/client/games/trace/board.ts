// Affichage d'un plateau de Tracé : obstacles gris-bleu, trace bleue et flèche sur la tête. Aucun état : on
// redessine tout le plateau à chaque direction.

import type { Direction, Level, LiveView, TraceState } from '../../../shared/games/trace/rules.ts';
import { h, replaceChildren } from '../../platform/dom.ts';
import type { TraceStrings } from './strings.ts';

/** Côté d'une case jouable au plus, en pixels. */
const MAX_CELL = 54;

/** Côté minimal d'une case : le plateau reste lisible sur un téléphone. */
export const MIN_CELL = 26;

/** Côté d'une case selon la taille de la grille et la place disponible. */
export const cellSize = (size: number, available: number): number =>
  Math.max(MIN_CELL, Math.min(MAX_CELL, Math.floor((available - 16) / size)));

const ARROWS: Record<Direction, string> = { up: '↑', down: '↓', left: '←', right: '→' };

type BoardState = Pick<TraceState, 'filled' | 'head' | 'last'>;

export interface BoardOptions {
  /** Largeur disponible en pixels. */
  width: number;
  /** Textes du plateau pour les lecteurs d'écran. */
  strings?: TraceStrings;
}

function cellClasses(level: Level, state: BoardState, cell: number): string[] {
  const classes = ['tr-cell'];
  if (level.walls[cell]) classes.push('tr-wall');
  else if (state.filled[cell]) classes.push('tr-filled');
  if (cell === state.head) classes.push('tr-head');
  return classes;
}

const cellText = (state: BoardState, cell: number): string =>
  cell === state.head ? (state.last === null ? '•' : (ARROWS[state.last] ?? '•')) : '';

/** Plateau jouable ou de replay dans `host`. */
export function renderBoard(host: HTMLElement, level: Level, state: BoardState, options: BoardOptions): void {
  const side = cellSize(level.size, options.width);
  const board = h(
    'div',
    {
      class: 'tr-board',
      style: { '--cs': `${side}px`, '--n': String(level.size) },
      attrs: options.strings ? { role: 'img', 'aria-label': options.strings.board } : {},
    },
    ...Array.from({ length: level.size * level.size }, (_, cell) =>
      h(
        'div',
        { class: cellClasses(level, state, cell).join(' '), attrs: { 'data-cell': String(cell) } },
        cellText(state, cell),
      ),
    ),
  );
  replaceChildren(host, board);
}

/** Aperçu en direct d'un autre joueur : ses obstacles, sa trace et sa tête. */
export function renderMiniBoard(level: Level, live: LiveView): HTMLElement {
  const state: BoardState = { filled: live.filled, head: live.head, last: live.last };
  const board = h(
    'div',
    { class: 'tr-board tr-mini-board', style: { '--n': String(level.size) } },
    ...Array.from({ length: level.size * level.size }, (_, cell) =>
      h('div', { class: cellClasses(level, state, cell).join(' ') }, cellText(state, cell)),
    ),
  );
  return h('div', { class: 'mini tr-mini' }, board);
}
