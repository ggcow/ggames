// Génération des niveaux de Nonogrammes : motifs tirés au hasard, gardés seulement s'ils ont une solution
// unique, puis choisis pour que la difficulté monte à l'intérieur de chaque taille. Utilisé uniquement par
// `npm run levels` (qui écrit levels.ts) et par les tests : les joueurs et le serveur lisent les niveaux
// enregistrés, jamais générés à la volée.

import { createRandom } from '../random.ts';
import {
  colClues,
  hasUniqueSolution,
  LEVEL_COUNT,
  type Level,
  levelToString,
  MAX_SIZE,
  MIN_SIZE,
  rowClues,
} from './rules.ts';

/** Tirages au plus pour un niveau, avant d'abandonner la génération. */
export const MAX_DRAWS = 3000;

/** Motifs uniques essayés par niveau : on garde le plus simple ou le plus difficile selon l'avancement. */
export const CANDIDATES = 24;

/** Dernier niveau de chaque taille de grille, de 5 × 5 à 10 × 10 : les tailles montent vite. */
const SIZE_ENDS = [8, 19, 34, 53, 78, LEVEL_COUNT] as const;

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

/** Motif tiré au hasard : chaque case est noire avec la densité donnée. */
function randomLevel(size: number, random: () => number): Level {
  const density = 0.42 + random() * 0.16;
  const solution = Array.from({ length: size * size }, () => random() < density);
  return { size, solution };
}

/** Vrai si le motif est assez fourni pour faire un nonogramme intéressant, ni presque vide ni presque plein. */
function isBalanced(level: Level): boolean {
  const filled = level.solution.filter(Boolean).length;
  const total = level.solution.length;
  return filled >= Math.ceil(total * 0.2) && filled <= Math.floor(total * 0.8);
}

/** Vrai si une ligne ou une colonne est entièrement noire : une barre pleine, trop facile et sans intérêt. */
function hasFullBar(level: Level): boolean {
  const { size, solution } = level;
  for (let row = 0; row < size; row++) {
    if (solution.slice(row * size, (row + 1) * size).every(Boolean)) return true;
  }
  for (let col = 0; col < size; col++) {
    let full = true;
    for (let row = 0; row < size && full; row++) full = solution[row * size + col] === true;
    if (full) return true;
  }
  return false;
}

/** Difficulté d'un motif : nombre total de suites noires de ses lignes et de ses colonnes. */
export const complexity = (level: Level): number => rowClues(level).flat().length + colClues(level).flat().length;

/** Motifs uniques tirés selon `seed`, assez différents et hors de `avoid`, au nombre de `count`. */
function candidatesFor(size: number, seed: number, avoid: ReadonlySet<string>, count: number): Level[] {
  const random = createRandom(seed);
  const found: Level[] = [];
  const local = new Set<string>();
  for (let draw = 0; draw < MAX_DRAWS && found.length < count; draw++) {
    const level = randomLevel(size, random);
    if (!isBalanced(level) || hasFullBar(level)) continue;
    const text = levelToString(level);
    if (avoid.has(text) || local.has(text)) continue;
    if (!hasUniqueSolution(level)) continue;
    local.add(text);
    found.push(level);
  }
  if (found.length < count) throw new Error(`moins de ${count} motifs uniques de ${size} cases`);
  return found;
}

/**
 * Niveau de côté `size` tiré selon `seed` qui a une solution unique. `avoid` écarte des motifs déjà retenus.
 * Même résultat pour une même graine.
 */
export function generateLevelFor(size: number, seed: number, avoid: ReadonlySet<string> = new Set()): Level {
  return candidatesFor(size, seed, avoid, 1)[0] as Level;
}

/**
 * Niveau enregistré numéro `level`, à partir de sa propre graine. Parmi les motifs candidats, plus le niveau
 * avance dans sa taille et plus le motif a de suites noires, donc d'indices à croiser.
 */
export function generateLevel(level: number, avoid?: ReadonlySet<string>): Level {
  const size = levelSize(level);
  const candidates = candidatesFor(size, level, avoid ?? new Set(), CANDIDATES);
  candidates.sort((a, b) => complexity(a) - complexity(b) || levelToString(a).localeCompare(levelToString(b)));
  const index = Math.round((0.15 + 0.8 * sizeProgress(level)) * (CANDIDATES - 1));
  return candidates[Math.max(0, Math.min(CANDIDATES - 1, index))] as Level;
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
