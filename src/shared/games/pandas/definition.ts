// Définition du jeu Pandas pour la plateforme : grilles enregistrées de la campagne, replays.

import { campaignCompareKeys, campaignIsUnlocked, parseCampaignKey } from '../campaign.ts';
import type { GameDefinition, ReplayOutcome } from '../game.ts';
import { LEVELS } from './levels.ts';
import { findSolutions, type Grid, isSolved, LEVEL_COUNT, type Pandas, parseGrid } from './rules.ts';

export const PANDAS_ID = 'pandas';

/** Grille enregistrée du niveau `level`, ou `null` s'il n'existe pas. */
export function levelGrid(level: number): Grid | null {
  const text = LEVELS[level - 1];
  return text === undefined ? null : parseGrid(text);
}

/** Grille d'une clé, ou `null` si la clé est invalide. */
export function startGrid(key: string): Grid | null {
  const level = parseCampaignKey(key, LEVEL_COUNT);
  return level === null ? null : levelGrid(level);
}

/* ---------- Tentatives ---------- */

/**
 * Où en est une partie : les pandas bien posés et la case tentée à tort, s'il y en a une. Une tentative sur une
 * case de la solution (unique) y pose un panda ; une autre perd la partie.
 */
export interface PandasState {
  pandas: Pandas;
  misses: readonly number[];
}

export const isLost = (state: PandasState): boolean => state.misses.length > 0;

/** Pandas de la solution d'une grille ; chaque grille enregistrée en a exactement une. */
export const solutionOf = (grid: Grid): Pandas => findSolutions(grid, 1).solutions[0] ?? [];

/**
 * Tente de poser un panda sur `cell`. Renvoie l'état suivant, ou `null` si la tentative est impossible : case
 * hors de la grille ou déjà tentée, partie déjà gagnée ou perdue.
 */
export function attempt(grid: Grid, solution: Pandas, state: PandasState, cell: number): PandasState | null {
  const over = isSolved(grid, state.pandas) || isLost(state);
  const tried = state.pandas.includes(cell) || state.misses.includes(cell);
  if (over || tried || cell < 0 || cell >= grid.size * grid.size) return null;
  return solution.includes(cell)
    ? { pandas: [...state.pandas, cell].sort((a, b) => a - b), misses: state.misses }
    : { pandas: state.pandas, misses: [...state.misses, cell] };
}

/* ---------- Replays ---------- */

/** Préfixe du format actuel. Les replays sans préfixe datent du format à deux chiffres. */
const VERSION = 'v2:';

/** Largeur d'une case dans le format historique. */
const LEGACY_WIDTH = 2;

/**
 * Un replay est la suite des cases tentées. Les croix de repérage restent sur l'écran du joueur et n'entrent pas
 * dans le replay. Format actuel : `v2:` puis les cases en décimal, séparées par un point. Ex. "v2:7.42.100.120".
 * Les replays enregistrés avant ce format, sur deux chiffres, restent lisibles : "071233".
 */
export const encodeActions = (cells: readonly number[]): string =>
  cells.length === 0 ? '' : `${VERSION}${cells.join('.')}`;

export function decodeActions(replay: string): number[] | null {
  if (replay.startsWith(VERSION)) {
    const body = replay.slice(VERSION.length);
    if (body === '') return [];
    if (!/^\d+(\.\d+)*$/.test(body)) return null;
    return body.split('.').map(Number);
  }
  // Format historique : deux chiffres par case, cases 0 à 99.
  if (replay.length % LEGACY_WIDTH !== 0 || !/^\d*$/.test(replay)) return null;
  return Array.from({ length: replay.length / LEGACY_WIDTH }, (_, i) =>
    Number(replay.slice(i * LEGACY_WIDTH, i * LEGACY_WIDTH + LEGACY_WIDTH)),
  );
}

/** États successifs d'une partie (index 0 = départ), ou `null` si une tentative est impossible. */
export function playActions(grid: Grid, cells: readonly number[]): PandasState[] | null {
  const solution = solutionOf(grid);
  const states: PandasState[] = [{ pandas: [], misses: [] }];
  for (const cell of cells) {
    const next = attempt(grid, solution, states[states.length - 1] ?? { pandas: [], misses: [] }, cell);
    if (!next) return null;
    states.push(next);
  }
  return states;
}

/* ---------- Définition ---------- */

/** Blocage d'un niveau après une défaite, pour le joueur qui l'a perdu. */
export const LOSS_COOLDOWN_MS = 30 * 60 * 1000;

/** Niveaux pas encore gagnés jouables à la fois : un niveau bloqué n'arrête pas la progression. */
export const OPEN_LEVELS = 3;

export const pandas: GameDefinition = {
  id: PANDAS_ID,
  scoreOrder: 'asc',
  isValidKey: (key) => parseCampaignKey(key, LEVEL_COUNT) !== null,
  compareKeys: (a, b) => campaignCompareKeys(a, b, LEVEL_COUNT),
  isUnlocked: (key, won) => campaignIsUnlocked(key, won, LEVEL_COUNT, OPEN_LEVELS),
  lossCooldownMs: LOSS_COOLDOWN_MS,
  replay(key, replay): ReplayOutcome | null {
    const grid = startGrid(key);
    if (!grid) return null;
    const cells = decodeActions(replay);
    const states = cells ? playActions(grid, cells) : null;
    const last = states?.[states.length - 1];
    if (!last) return null;
    return { finished: isSolved(grid, last.pandas), value: last.misses.length };
  },
  // Pas de score : seule la réussite compte. Le nombre d'erreurs (0 pour une victoire, 1 pour une défaite) est
  // gardé avec la partie, sans être affiché.
  bestPossible: () => null,
};
