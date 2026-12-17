// Affichage d'une grille de Nonogrammes avec ses indices. Aucun état : on redessine toute la grille à chaque
// changement.

import {
  type Cell,
  colClues,
  colOf,
  type Level,
  type LiveView,
  rowClues,
  rowOf,
} from '../../../shared/games/nonogram/rules.ts';
import { h, replaceChildren } from '../../platform/dom.ts';
import type { NonogramStrings } from './strings.ts';

/** Côté d'une case touchable au plus, en pixels. */
const MAX_CELL = 40;

/** Largeur de la colonne des indices, en nombre de cases. */
const CLUE_COLUMNS = 2.4;

/** Largeur de calcul d'un aperçu, que la feuille de style étire ensuite à la largeur de sa carte. */
export const MINI_WIDTH = 88;

export interface BoardOptions {
  /** Largeur disponible en pixels. */
  width: number;
  /** Textes des cases pour les lecteurs d'écran ; sans eux, la grille n'est pas touchable. */
  strings?: NonogramStrings;
  /** Appelé au toucher d'une case, avec l'événement de clic du navigateur. */
  onTap?: (cell: number, event?: MouseEvent) => void;
  /** Appelé au clic droit d'une case : y met une croix (ou l'enlève). */
  onCross?: (cell: number) => void;
}

/** Côté d'une case selon la taille de la grille et la place disponible : la grille et ses indices tiennent en largeur. */
export const cellSize = (size: number, available: number): number =>
  Math.max(18, Math.min(MAX_CELL, Math.floor((available - 4) / (size + CLUE_COLUMNS))));

/** Indices lisibles d'une ligne ou d'une colonne ; vide se dit 0. */
const clueText = (clue: readonly number[]): string => (clue.length === 0 ? '0' : clue.join(' '));

function clueElement(clue: readonly number[], className: string, label: string): HTMLElement {
  const element = h(
    'div',
    { class: `ng-clue ${className}`, attrs: { 'aria-label': label } },
    ...clueText(clue)
      .split(' ')
      .map((number) => h('span', { class: 'ng-number' }, number)),
  );
  return element;
}

const stateOf = (cell: Cell): 'empty' | 'black' | 'crossed' =>
  cell === 1 ? 'black' : cell === 2 ? 'crossed' : 'empty';

function renderCell(level: Level, cell: number, cells: readonly Cell[], options: BoardOptions): HTMLElement {
  const state = cells[cell] ?? 0;
  const row = rowOf(cell, level.size);
  const col = colOf(cell, level.size);
  const classes = ['ng-cell', `ng-${stateOf(state)}`];
  if ((col + 1) % 5 === 0 && col < level.size - 1) classes.push('block-right');
  if ((row + 1) % 5 === 0 && row < level.size - 1) classes.push('block-bottom');
  const content = state === 2 ? '✕' : '';
  const { strings, onTap, onCross } = options;
  if (!strings || !onTap) {
    return h('div', { class: classes.join(' ') }, content);
  }
  const label = `${strings.cell(row + 1, col + 1)}, ${strings[stateOf(state)]}`;
  return h(
    'button',
    {
      class: classes.join(' '),
      type: 'button',
      attrs: { 'aria-label': label, 'data-cell': String(cell) },
      on: {
        click: (event: MouseEvent) => onTap(cell, event),
        ...(onCross
          ? {
              contextmenu: (event: MouseEvent) => {
                event.preventDefault();
                onCross(cell);
              },
            }
          : {}),
      },
    },
    content,
  );
}

/** Grille et indices d'un niveau, avec les cases dans l'état `cells`. */
export function renderBoard(host: HTMLElement, level: Level, cells: readonly Cell[], options: BoardOptions): void {
  const side = cellSize(level.size, options.width);
  const rows = rowClues(level);
  const cols = colClues(level);
  const { strings } = options;
  const children: HTMLElement[] = [h('div', { class: 'ng-corner' })];
  cols.forEach((clue, col) => {
    const numbers = clueText(clue);
    const label = strings ? strings.colClue(col + 1, numbers) : numbers;
    children.push(clueElement(clue, 'ng-col-clue', label));
  });
  rows.forEach((clue, row) => {
    const numbers = clueText(clue);
    const label = strings ? strings.rowClue(row + 1, numbers) : numbers;
    children.push(clueElement(clue, 'ng-row-clue', label));
    for (let col = 0; col < level.size; col++) {
      children.push(renderCell(level, row * level.size + col, cells, options));
    }
  });
  const board = h(
    'div',
    {
      class: 'ng-board',
      style: { '--cs': `${side}px`, '--n': String(level.size) },
    },
    ...children,
  );
  replaceChildren(host, board);
}

/** Aperçu en direct d'un autre joueur : ses cases noires et croisées, sans indices. */
export function renderMiniBoard(live: LiveView): HTMLElement {
  const grid = h(
    'div',
    { class: 'ng-mini-grid', style: { '--n': String(live.size) } },
    ...live.cells.map((cell) => h('div', { class: `ng-mini-cell ng-${stateOf(cell)}` }, cell === 2 ? '✕' : '')),
  );
  return h('div', { class: 'mini ng-mini' }, grid);
}
