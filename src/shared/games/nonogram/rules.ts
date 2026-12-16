// Règles des Nonogrammes : grille à noircir d'après les nombres de chaque ligne et de chaque colonne.
// Fonctions pures, partagées par le client et le serveur.

/** Côté de la plus petite et de la plus grande grille : la plus grande tient encore sur un écran de 375 px. */
export const MIN_SIZE = 5;
export const MAX_SIZE = 10;

/** Niveaux de la campagne : six pages, une taille de grille par page. */
export const LEVEL_COUNT = 120;

/** État d'une case : vide, noircie ou marquée d'une croix. */
export type Cell = 0 | 1 | 2;

/** Grille d'un niveau : `size` × `size` cases et la solution (vrai pour une case noire). */
export interface Level {
  readonly size: number;
  readonly solution: readonly boolean[];
}

export const rowOf = (cell: number, size: number): number => Math.floor(cell / size);
export const colOf = (cell: number, size: number): number => cell % size;

/** Cases de la grille au départ : toutes vides. */
export const emptyCells = (level: Level): Cell[] => Array.from({ length: level.size * level.size }, () => 0);

/** Indices d'une ligne ou d'une colonne : longueur de chaque suite de cases noires, sans les zéros. */
export function clueOf(line: readonly boolean[]): number[] {
  const clue: number[] = [];
  let run = 0;
  for (const filled of line) {
    if (filled) run++;
    else if (run > 0) {
      clue.push(run);
      run = 0;
    }
  }
  if (run > 0) clue.push(run);
  return clue;
}

/** Indices des lignes de la grille. */
export function rowClues(level: Level): number[][] {
  return Array.from({ length: level.size }, (_, row) =>
    clueOf(level.solution.slice(row * level.size, (row + 1) * level.size)),
  );
}

/** Indices des colonnes de la grille. */
export function colClues(level: Level): number[][] {
  return Array.from({ length: level.size }, (_, col) =>
    clueOf(Array.from({ length: level.size }, (_, row) => level.solution[row * level.size + col] === true)),
  );
}

/** Encodage d'un motif : `#` pour une case noire, `.` pour une case blanche, lignes séparées par `/`. */
export function levelToString(level: Level): string {
  const rows: string[] = [];
  for (let row = 0; row < level.size; row++) {
    const cells = level.solution.slice(row * level.size, (row + 1) * level.size);
    rows.push(cells.map((filled) => (filled ? '#' : '.')).join(''));
  }
  return rows.join('/');
}

/** Grille encodée par `levelToString`, ou `null` si le texte n'en décrit pas une valide. */
export function parseLevel(text: string): Level | null {
  const rows = text.split('/');
  const size = rows.length;
  if (size < MIN_SIZE || size > MAX_SIZE || rows.some((row) => row.length !== size)) return null;
  const solution: boolean[] = [];
  for (const char of rows.join('')) {
    if (char !== '#' && char !== '.') return null;
    solution.push(char === '#');
  }
  if (!solution.includes(true) || !solution.includes(false)) return null;
  return { size, solution };
}

/** Case suivante d'un toucher : vide → noire → croisée → vide. */
export const nextCell = (cell: Cell): Cell => (cell === 0 ? 1 : cell === 1 ? 2 : 0);

/** Vrai si les cases noircies sont exactement les cases noires de la solution ; les croix sont libres. */
export function isSolved(level: Level, cells: readonly Cell[]): boolean {
  if (cells.length !== level.solution.length) return false;
  return level.solution.every((filled, cell) => (cells[cell] === 1) === filled);
}

/* ---------- Solutions ---------- */

/** Motifs d'une ligne de `size` cases qui respectent l'indice `clue`, sous forme de masque de bits. */
export function linePatterns(size: number, clue: readonly number[]): number[] {
  const patterns: number[] = [];
  const place = (runIndex: number, col: number, mask: number) => {
    if (runIndex === clue.length) {
      patterns.push(mask);
      return;
    }
    const length = clue[runIndex] ?? 0;
    // Une case vide sépare deux suites, sauf avant la première.
    const gap = runIndex === 0 ? 0 : 1;
    const remaining = clue.slice(runIndex + 1).reduce((sum, value) => sum + value + 1, 0);
    for (let start = col + gap; start + length + remaining <= size; start++) {
      let next = mask;
      for (let offset = 0; offset < length; offset++) next |= 1 << (start + offset);
      place(runIndex + 1, start + length, next);
    }
  };
  place(0, 0, 0);
  return patterns;
}

/**
 * Nombre de solutions de la grille, comptées jusqu'à `limit` (2 suffit à vérifier qu'elle est unique).
 * Une ligne à la fois : chaque motif de ligne doit rester compatible avec le début de chaque colonne.
 */
export function countSolutions(level: Level, limit = 2): number {
  const { size } = level;
  const rowMasks = rowClues(level).map((clue) => linePatterns(size, clue));
  const colPatterns = colClues(level).map((clue) => linePatterns(size, clue));
  // Pour chaque colonne et chaque hauteur `depth`, préfixes de colonne possibles.
  const allowed: Set<number>[][] = colPatterns.map((patterns) => {
    const byDepth: Set<number>[] = Array.from({ length: size + 1 }, () => new Set<number>());
    for (let depth = 0; depth <= size; depth++) {
      const mask = (1 << depth) - 1;
      for (const pattern of patterns) byDepth[depth]?.add(pattern & mask);
    }
    return byDepth;
  });
  let found = 0;
  const search = (row: number, prefixes: readonly number[]) => {
    if (found >= limit) return;
    if (row === size) {
      found++;
      return;
    }
    for (const mask of rowMasks[row] ?? []) {
      const next = prefixes.map((prefix, col) => prefix | (((mask >> col) & 1) << row));
      const ok = next.every((prefix, col) => allowed[col]?.[row + 1]?.has(prefix) ?? false);
      if (ok) search(row + 1, next);
      if (found >= limit) return;
    }
  };
  // Le motif enregistré est une solution ; la recherche exhaustive vérifie qu'il est la seule.
  search(
    0,
    Array.from({ length: size }, () => 0),
  );
  return found;
}

/** Vrai si la grille a une solution unique : le motif enregistré, et aucun autre. */
export const hasUniqueSolution = (level: Level): boolean => countSolutions(level, 2) === 1;

/* ---------- État diffusé en direct ---------- */

export interface LiveView {
  readonly size: number;
  readonly cells: readonly Cell[];
}

/** État d'une partie pour les autres joueurs : une ligne de chiffres par rangée (0 vide, 1 noire, 2 croisée). */
export function liveState(level: Level, cells: readonly Cell[]): string {
  const rows: string[] = [];
  for (let row = 0; row < level.size; row++) {
    rows.push(cells.slice(row * level.size, (row + 1) * level.size).join(''));
  }
  return rows.join('/');
}

/** Vue d'un état diffusé par `liveState`, ou `null` s'il est illisible. */
export function parseLiveState(state: string): LiveView | null {
  const rows = state.split('/');
  const size = rows.length;
  if (size < MIN_SIZE || size > MAX_SIZE || rows.some((row) => row.length !== size)) return null;
  if (!/^[012]+$/.test(rows.join(''))) return null;
  return { size, cells: [...rows.join('')].map((char) => Number(char) as Cell) };
}
