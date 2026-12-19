// Génération des niveaux de Tracé : une trace gagnante est construite d'abord, puis toutes les cases hors de la
// trace deviennent des obstacles. Chaque virage bloque la case tout droit, si bien que la trace obtenue est
// toujours une suite de directions valide qui remplit la grille. Utilisé uniquement par `npm run levels` (qui
// écrit levels.ts) et par les tests : les joueurs et le serveur lisent les niveaux enregistrés.

import { createRandom, shuffle } from '../random.ts';
import {
  applyMove,
  availableMoves,
  DIRECTIONS,
  type Direction,
  initialState,
  LEVEL_COUNT,
  type Level,
  levelToString,
  MAX_SIZE,
  MIN_SIZE,
  parseLevel,
  shortestSolution,
} from './rules.ts';

/** Dernier niveau de chaque taille de grille, de 5 × 5 à 8 × 8. */
export const SIZE_ENDS = [2, 10, 30, LEVEL_COUNT] as const;

/** Candidats évalués par niveau : on garde celui dont la solution est la plus proche du niveau visé. */
export const CANDIDATES = 120;

/** Nombre de tirages de trace par candidat avant d'abandonner. */
const PATH_ATTEMPTS = 20;

/** Nœuds explorés au plus par tirage de trace. */
const PATH_NODES = 15_000;

/** Budget du solveur par candidat. */
const SOLVER_LIMIT = 100_000;

/** Côté de la grille du niveau `level`. */
export function levelSize(level: number): number {
  for (let index = 0; index < SIZE_ENDS.length; index++) {
    if (level <= (SIZE_ENDS[index] ?? LEVEL_COUNT)) return MIN_SIZE + index;
  }
  return MAX_SIZE;
}

/** Premier niveau de la taille du niveau `level`. */
function sizeStart(level: number): number {
  const index = levelSize(level) - MIN_SIZE;
  return index === 0 ? 1 : (SIZE_ENDS[index - 1] ?? 0) + 1;
}

/** Avancement du niveau dans sa taille, de 0 (premier) à 1 (dernier). */
function sizeProgress(level: number): number {
  const size = levelSize(level);
  const start = sizeStart(level);
  const end = SIZE_ENDS[size - MIN_SIZE] ?? LEVEL_COUNT;
  return end <= start ? 1 : (level - start) / (end - start);
}

const STEPS: Record<Direction, readonly [number, number]> = {
  up: [-1, 0],
  down: [1, 0],
  left: [0, -1],
  right: [0, 1],
};

/** Case voisine dans une direction, ou `-1` hors de la grille. */
function neighbor(size: number, cell: number, direction: Direction): number {
  const [dr, dc] = STEPS[direction];
  const row = Math.floor(cell / size) + dr;
  const col = (cell % size) + dc;
  return row < 0 || row >= size || col < 0 || col >= size ? -1 : row * size + col;
}

/**
 * Trace auto-évitante de `target` cases : à chaque virage, la case tout droit est réservée comme obstacle pour
 * que la direction précédente s'arrête bien là. Le départ peut être n'importe quelle case.
 */
function randomPath(size: number, random: () => number, target: number): number[] | null {
  const total = size * size;
  for (let attempt = 0; attempt < PATH_ATTEMPTS; attempt++) {
    const visited = Array.from({ length: total }, () => false);
    const blocked = Array.from({ length: total }, () => false);
    const start = Math.floor(random() * total);
    visited[start] = true;
    const path = [start];
    let nodes = 0;

    const step = (current: number, direction: Direction | null): boolean => {
      if (path.length >= target) return true;
      if (nodes++ >= PATH_NODES) return false;
      const actions: { direction: Direction; block: number }[] = [];
      for (const nextDirection of DIRECTIONS) {
        const next = neighbor(size, current, nextDirection);
        if (next < 0 || visited[next] || blocked[next]) continue;
        let block = -1;
        if (direction !== null && nextDirection !== direction) {
          const ahead = neighbor(size, current, direction);
          if (ahead >= 0 && !visited[ahead] && !blocked[ahead]) block = ahead;
        }
        actions.push({ direction: nextDirection, block });
      }
      if (actions.length === 0) return false;
      shuffle(actions, random);
      // Continuer tout droit garde la trace lisible, sans rendre la grille trop facile.
      if (direction !== null && random() < 0.05) {
        const index = actions.findIndex((action) => action.direction === direction);
        if (index > 0) {
          const [straight] = actions.splice(index, 1);
          if (straight) actions.unshift(straight);
        }
      }
      for (const action of actions) {
        const next = neighbor(size, current, action.direction);
        if (next < 0 || visited[next] || blocked[next]) continue;
        if (action.block >= 0) blocked[action.block] = true;
        visited[next] = true;
        path.push(next);
        if (step(next, action.direction)) return true;
        path.pop();
        visited[next] = false;
        if (action.block >= 0) blocked[action.block] = false;
        if (nodes >= PATH_NODES) return false;
      }
      return false;
    };

    if (step(start, null)) return path;
  }
  return null;
}

/** Grille d'une trace : les cases de la trace sont jouables, toutes les autres deviennent des obstacles. */
export function levelFromPath(size: number, path: readonly number[]): Level {
  const walls = Array.from({ length: size * size }, () => true);
  for (const cell of path) walls[cell] = false;
  const text = Array.from({ length: size }, (_, row) =>
    Array.from({ length: size }, (_, col) => {
      const cell = row * size + col;
      if (cell === path[0]) return 'S';
      return walls[cell] ? '#' : '.';
    }).join(''),
  ).join('/');
  return parseLevel(text) as Level;
}

/** Nombre de directions de la trace elle-même (un virage ouvre une nouvelle direction). */
export function pathSegments(size: number, path: readonly number[]): number {
  let segments = 0;
  let previous: Direction | null = null;
  for (let index = 1; index < path.length; index++) {
    const from = path[index - 1] ?? 0;
    const to = path[index] ?? 0;
    const dr = Math.floor(to / size) - Math.floor(from / size);
    const dc = (to % size) - (from % size);
    const direction: Direction = dr < 0 ? 'up' : dr > 0 ? 'down' : dc < 0 ? 'left' : 'right';
    if (direction !== previous) segments++;
    previous = direction;
  }
  return segments;
}

interface Candidate {
  readonly text: string;
  readonly moves: number;
  readonly difficulty: number;
  readonly openCount: number;
}

/**
 * Difficulté d'une solution : ses directions, plus les directions disponibles à chaque pas qui ne sont pas
 * celles de la solution. Un niveau à couloir unique n'a aucune direction de plus et reste facile.
 */
function difficultyOf(level: Level, directions: readonly Direction[]): number {
  let state = initialState(level);
  let extra = 0;
  for (const direction of directions) {
    extra += availableMoves(level, state).length - 1;
    const next = applyMove(level, state, direction);
    if (!next) break;
    state = next;
  }
  return directions.length + extra;
}

/** Difficulté visée pour le niveau `level` : croît avec l'avancement dans la taille. */
function targetDifficulty(level: number): number {
  const size = levelSize(level);
  const base = size === 5 ? 18 : size === 6 ? 22 : size === 7 ? 27 : 31;
  const span = size === 5 ? 2 : size === 6 ? 3 : size === 7 ? 7 : 13;
  return base + Math.round(span * sizeProgress(level));
}

function candidatesFor(level: number, avoid: ReadonlySet<string>): Candidate[] {
  const size = levelSize(level);
  const total = size * size;
  const random = createRandom(level * 7919 + 17);
  const found: Candidate[] = [];
  const local = new Set<string>();
  for (let attempt = 0; attempt < CANDIDATES * 3 && found.length < CANDIDATES; attempt++) {
    const share = Math.min(1, 0.7 + random() * 0.3);
    const path = randomPath(size, random, Math.max(size + 2, Math.round(total * share)));
    if (!path) continue;
    const levelValue = levelFromPath(size, path);
    const text = levelToString(levelValue);
    if (avoid.has(text) || local.has(text)) continue;
    const result = shortestSolution(levelValue, undefined, SOLVER_LIMIT);
    if (result.kind !== 'solved') continue;
    local.add(text);
    found.push({
      text,
      moves: result.moves,
      difficulty: difficultyOf(levelValue, result.directions),
      openCount: levelValue.openCount,
    });
  }
  if (found.length === 0) throw new Error(`aucun niveau ${level} généré (${size} × ${size})`);
  return found;
}

/**
 * Niveau enregistré numéro `level`, à partir de sa propre graine. Parmi les candidats, on garde celui dont la
 * difficulté s'approche le plus de celle visée, avec un peu de variété.
 */
export function generateLevel(level: number, avoid: ReadonlySet<string> = new Set()): Level {
  const candidates = candidatesFor(level, avoid);
  const wanted = targetDifficulty(level);
  candidates.sort(
    (a, b) =>
      Math.abs(a.difficulty - wanted) - Math.abs(b.difficulty - wanted) ||
      b.openCount - a.openCount ||
      a.text.localeCompare(b.text),
  );
  const text = candidates[0]?.text ?? '';
  return parseLevel(text) as Level;
}

/**
 * Niveaux 1 à `count` de la campagne, encodés comme dans levels.ts, tous différents. `progress` est appelé après
 * chaque niveau.
 */
export function generateLevels(count: number, progress?: (level: number) => void): string[] {
  const levels: string[] = [];
  const seen = new Set<string>();
  for (let level = 1; level <= count; level++) {
    const text = levelToString(generateLevel(level, seen));
    seen.add(text);
    levels.push(text);
    progress?.(level);
  }
  return levels;
}
