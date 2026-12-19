// Règles du jeu Tracé : un serpent part de sa case de départ et file dans la direction choisie jusqu'au premier
// mur, obstacle ou morceau de sa trace. Il faut remplir toutes les cases jouables. Fonctions pures, partagées par
// le client et le serveur.

/** Côté de la plus petite et de la plus grande grille : la plus grande tient sur un écran de 375 px. */
export const MIN_SIZE = 5;
export const MAX_SIZE = 8;

/** Niveaux de la campagne : cinq pages de vingt. */
export const LEVEL_COUNT = 100;

export type Direction = 'up' | 'down' | 'left' | 'right';

export const DIRECTIONS: readonly Direction[] = ['up', 'down', 'left', 'right'];

const STEPS: Record<Direction, readonly [number, number]> = {
  up: [-1, 0],
  down: [1, 0],
  left: [0, -1],
  right: [0, 1],
};

const DIRECTION_CODES: Record<Direction | 'none', string> = {
  up: 'U',
  down: 'D',
  left: 'L',
  right: 'R',
  none: '-',
};

const CODE_DIRECTIONS: Record<string, Direction | null> = { U: 'up', D: 'down', L: 'left', R: 'right', '-': null };

/** Grille d'un niveau : cases jouables ou obstacles, et case de départ du serpent. */
export interface Level {
  readonly size: number;
  readonly start: number;
  readonly walls: readonly boolean[];
  readonly openCount: number;
}

/** État d'une partie : cases déjà remplies, tête du serpent et dernière direction jouée. */
export interface TraceState {
  readonly filled: readonly boolean[];
  readonly filledCount: number;
  readonly head: number;
  readonly last: Direction | null;
}

export const rowOf = (cell: number, size: number): number => Math.floor(cell / size);
export const colOf = (cell: number, size: number): number => cell % size;

/** Encodage d'un niveau : `#` pour un obstacle, `.` pour une case jouable, `S` pour le départ, lignes par `/`. */
export function levelToString(level: Level): string {
  const rows: string[] = [];
  for (let row = 0; row < level.size; row++) {
    let line = '';
    for (let col = 0; col < level.size; col++) {
      const cell = row * level.size + col;
      line += cell === level.start ? 'S' : (level.walls[cell] ?? true) ? '#' : '.';
    }
    rows.push(line);
  }
  return rows.join('/');
}

/** Grille encodée par `levelToString`, ou `null` si le texte n'en décrit pas une valide. */
export function parseLevel(text: string): Level | null {
  const rows = text.split('/');
  const size = rows.length;
  if (size < MIN_SIZE || size > MAX_SIZE || rows.some((row) => row.length !== size)) return null;
  const walls: boolean[] = [];
  let start = -1;
  let openCount = 0;
  for (const char of rows.join('')) {
    if (char !== '#' && char !== '.' && char !== 'S') return null;
    const cell = walls.length;
    walls.push(char === '#');
    if (char === 'S') {
      if (start !== -1) return null;
      start = cell;
    }
    if (char !== '#') openCount++;
  }
  if (start === -1 || openCount < 2) return null;
  return { size, start, walls, openCount };
}

/** État de départ : seule la case de départ est remplie. */
export function initialState(level: Level): TraceState {
  const filled = Array.from({ length: level.size * level.size }, () => false);
  filled[level.start] = true;
  return { filled, filledCount: 1, head: level.start, last: null };
}

/**
 * Joue une direction depuis `state` : le serpent avance tant que la case suivante est jouable et vide.
 * Renvoie `null` si la direction ne fait pas bouger le serpent.
 */
export function applyMove(level: Level, state: TraceState, direction: Direction): TraceState | null {
  const { size } = level;
  const [dr, dc] = STEPS[direction];
  let row = rowOf(state.head, size) + dr;
  let col = colOf(state.head, size) + dc;
  let head = state.head;
  let filledCount = state.filledCount;
  let moved = false;
  const filled = [...state.filled];
  while (row >= 0 && row < size && col >= 0 && col < size) {
    const cell = row * size + col;
    if (level.walls[cell] || filled[cell]) break;
    filled[cell] = true;
    filledCount++;
    head = cell;
    moved = true;
    row += dr;
    col += dc;
  }
  if (!moved) return null;
  return { filled, filledCount, head, last: direction };
}

/** Vrai si toutes les cases jouables sont remplies. */
export const isSolved = (level: Level, state: TraceState): boolean => state.filledCount === level.openCount;

/** Toutes les directions qui font réellement avancer le serpent depuis `state`. */
export function availableMoves(level: Level, state: TraceState): Direction[] {
  return DIRECTIONS.filter((direction) => applyMove(level, state, direction) !== null);
}

/* ---------- Solveur ---------- */

/** Résultat d'une recherche de solution. */
export type SolveResult =
  | { kind: 'solved'; moves: number; directions: readonly Direction[] }
  | { kind: 'impossible' }
  /** La recherche a dépassé son budget : l'issue reste inconnue. */
  | { kind: 'limit' };

/** Budget par défaut : assez pour les niveaux de la campagne sur un téléphone. */
export const SOLVE_LIMIT = 200_000;

/**
 * Solution la plus courte depuis `state` (le départ par défaut), ou issue de la recherche dans la limite de
 * `limit` états explorés. Chaque coup remplit au moins une case : le graphe est acyclique, la mémoïsation est sûre.
 */
export function shortestSolution(
  level: Level,
  state: TraceState = initialState(level),
  limit = SOLVE_LIMIT,
): SolveResult {
  if (isSolved(level, state)) return { kind: 'solved', moves: 0, directions: [] };
  const { size } = level;
  let target = 0n;
  for (let cell = 0; cell < size * size; cell++) {
    if (!level.walls[cell]) target |= 1n << BigInt(cell);
  }
  let startMask = 0n;
  state.filled.forEach((filled, cell) => {
    if (filled) startMask |= 1n << BigInt(cell);
  });
  const memo = new Map<bigint, number>();
  const choice = new Map<bigint, Direction>();
  let explored = 0;
  let aborted = false;

  const slide = (mask: bigint, head: number, direction: Direction): { mask: bigint; head: number } | null => {
    const [dr, dc] = STEPS[direction];
    let row = rowOf(head, size) + dr;
    let col = colOf(head, size) + dc;
    let nextMask = mask;
    let nextHead = head;
    let moved = false;
    while (row >= 0 && row < size && col >= 0 && col < size) {
      const cell = row * size + col;
      if (level.walls[cell]) break;
      const bit = 1n << BigInt(cell);
      if (nextMask & bit) break;
      nextMask |= bit;
      nextHead = cell;
      moved = true;
      row += dr;
      col += dc;
    }
    return moved ? { mask: nextMask, head: nextHead } : null;
  };

  const search = (mask: bigint, head: number): number => {
    if (mask === target) return 0;
    const key = (mask << 7n) | BigInt(head);
    const known = memo.get(key);
    if (known !== undefined) return known;
    if (explored >= limit) {
      aborted = true;
      return Number.POSITIVE_INFINITY;
    }
    explored++;
    let best = Number.POSITIVE_INFINITY;
    for (const direction of DIRECTIONS) {
      const next = slide(mask, head, direction);
      if (!next) continue;
      const rest = search(next.mask, next.head);
      if (aborted) return Number.POSITIVE_INFINITY;
      if (rest + 1 < best) {
        best = rest + 1;
        choice.set(key, direction);
      }
    }
    memo.set(key, best);
    return best;
  };

  const moves = search(startMask, state.head);
  if (aborted) return { kind: 'limit' };
  if (moves === Number.POSITIVE_INFINITY) return { kind: 'impossible' };
  const directions: Direction[] = [];
  let mask = startMask;
  let head = state.head;
  while (mask !== target) {
    const direction = choice.get((mask << 7n) | BigInt(head));
    const next = direction ? slide(mask, head, direction) : null;
    if (!direction || !next) return { kind: 'limit' };
    directions.push(direction);
    mask = next.mask;
    head = next.head;
  }
  return { kind: 'solved', moves, directions };
}

/* ---------- État diffusé en direct ---------- */

export interface LiveView {
  readonly level: number;
  readonly head: number;
  readonly last: Direction | null;
  readonly filled: readonly boolean[];
  readonly size: number;
}

/** État d'une partie pour les autres joueurs : niveau, tête, direction, puis cases remplies par rangées. */
export function liveState(number: number, level: Level, state: TraceState): string {
  const rows: string[] = [];
  for (let row = 0; row < level.size; row++) {
    let line = '';
    for (let col = 0; col < level.size; col++) line += state.filled[row * level.size + col] ? '1' : '0';
    rows.push(line);
  }
  return `${number}:${state.head.toString(36)}:${DIRECTION_CODES[state.last ?? 'none']}:${rows.join('/')}`;
}

/** Vue d'un état diffusé par `liveState`, ou `null` s'il est illisible. */
export function parseLiveState(state: string): LiveView | null {
  const match = /^(\d{1,3}):([0-9a-z]{1,2}):([UDLR-]):([01]+(?:\/[01]+)*)$/.exec(state);
  if (!match) return null;
  const level = Number(match[1]);
  const head = Number.parseInt(match[2] ?? '', 36);
  const last = CODE_DIRECTIONS[match[3] ?? ''] ?? null;
  const rows = (match[4] ?? '').split('/');
  const size = rows.length;
  if (level < 1 || size < MIN_SIZE || size > MAX_SIZE || rows.some((row) => row.length !== size)) return null;
  if (head < 0 || head >= size * size) return null;
  const filled = [...rows.join('')].map((char) => char === '1');
  if (!filled[head]) return null;
  return { level, head, last, filled, size };
}
