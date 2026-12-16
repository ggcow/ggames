// Génération des niveaux de Nonogrammes : motifs tirés au hasard, gardés seulement s'ils ont une solution
// unique. Utilisé uniquement par `npm run levels` (qui écrit levels.ts) et par les tests : les joueurs et le
// serveur lisent les niveaux enregistrés, jamais générés à la volée.

import { createRandom } from '../random.ts';
import { hasUniqueSolution, type Level, levelToString, MAX_SIZE, MIN_SIZE } from './rules.ts';

/** Tirages au plus pour un niveau, avant d'abandonner la génération. */
export const MAX_DRAWS = 3000;

/** Côté de la grille du niveau `level` : une taille par page de 20, de 5 à 10. */
export function pageSize(level: number): number {
  const page = Math.floor((Math.max(1, level) - 1) / 20);
  return Math.min(MAX_SIZE, MIN_SIZE + page);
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

/**
 * Niveau de côté `size` tiré selon `seed` qui a une solution unique. `avoid` écarte des motifs déjà retenus.
 * Même résultat pour une même graine ; échoue après `draws` tirages sans succès.
 */
export function generateLevelFor(
  size: number,
  seed: number,
  avoid: ReadonlySet<string> = new Set(),
  draws = MAX_DRAWS,
): Level {
  const random = createRandom(seed);
  for (let draw = 0; draw < draws; draw++) {
    const level = randomLevel(size, random);
    if (!isBalanced(level)) continue;
    const text = levelToString(level);
    if (!avoid.has(text) && hasUniqueSolution(level)) return level;
  }
  throw new Error(`aucun motif unique de ${size} cases après ${draws} tirages`);
}

/** Niveau enregistré numéro `level`, à partir de sa propre graine. */
export const generateLevel = (level: number, avoid?: ReadonlySet<string>): Level =>
  generateLevelFor(pageSize(level), level, avoid);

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
