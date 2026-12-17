// Définition du jeu Tracé pour la plateforme : niveaux enregistrés de la campagne, replays.

import { campaignCompareKeys, campaignIsUnlocked, parseCampaignKey } from '../campaign.ts';
import type { GameDefinition, ReplayOutcome } from '../game.ts';
import { countMoves } from '../moves.ts';
import { LEVELS } from './levels.ts';
import { OPTIMAL } from './optimal.ts';
import {
  applyMove,
  type Direction,
  initialState,
  isSolved,
  LEVEL_COUNT,
  type Level,
  parseLevel,
  type TraceState,
} from './rules.ts';

export const TRACE_ID = 'trace';

/** Niveau enregistré numéro `level`, ou `null` s'il n'existe pas. */
export function levelOf(level: number): Level | null {
  const text = LEVELS[level - 1];
  return text === undefined ? null : parseLevel(text);
}

/** Grille d'une clé, ou `null` si la clé est invalide. */
export function startLevel(key: string): Level | null {
  const level = parseCampaignKey(key, LEVEL_COUNT);
  return level === null ? null : levelOf(level);
}

/* ---------- Actions ---------- */

/** Une action : une direction donnée au serpent, ou l'annulation de la dernière direction. */
export type TraceAction = { type: 'move'; direction: Direction } | { type: 'undo' };

const ACTION_CODES: Record<Direction, string> = { up: 'U', down: 'D', left: 'L', right: 'R' };

const CODE_DIRECTIONS: Record<string, Direction> = { U: 'up', D: 'down', L: 'left', R: 'right' };

/** Encodage : `U`, `D`, `L`, `R` pour une direction, `u` pour annuler. Ex. "RDLuU". */
export const encodeActions = (actions: readonly TraceAction[]): string =>
  actions.map((action) => (action.type === 'undo' ? 'u' : ACTION_CODES[action.direction])).join('');

export function decodeActions(replay: string): TraceAction[] | null {
  if (!/^[UDLRu]*$/.test(replay)) return null;
  const actions: TraceAction[] = [];
  for (const char of replay) {
    if (char === 'u') actions.push({ type: 'undo' });
    else {
      const direction = CODE_DIRECTIONS[char];
      if (!direction) return null;
      actions.push({ type: 'move', direction });
    }
  }
  return actions;
}

/**
 * Applique les actions à la grille de départ. Renvoie chaque état intermédiaire (index 0 = départ), ou `null` si
 * une direction ne fait pas avancer le serpent ou si l'annulation n'a rien à annuler.
 */
export function playActions(level: Level, actions: readonly TraceAction[]): TraceState[] | null {
  const states: TraceState[] = [initialState(level)];
  const history: TraceState[] = [];
  let state = initialState(level);
  for (const action of actions) {
    if (action.type === 'undo') {
      const previous = history.pop();
      if (!previous) return null;
      state = previous;
    } else {
      const next = applyMove(level, state, action.direction);
      if (!next) return null;
      history.push(state);
      state = next;
    }
    states.push(state);
  }
  return states;
}

/* ---------- Définition ---------- */

export const trace: GameDefinition = {
  id: TRACE_ID,
  // Le score est le nombre de directions jouées : moins il y en a, mieux c'est.
  scoreOrder: 'asc',
  isValidKey: (key) => parseCampaignKey(key, LEVEL_COUNT) !== null,
  compareKeys: (a, b) => campaignCompareKeys(a, b, LEVEL_COUNT),
  isUnlocked: (key, won) => campaignIsUnlocked(key, won, LEVEL_COUNT),
  lossCooldownMs: 0,
  replay(key, replay): ReplayOutcome | null {
    const level = startLevel(key);
    const actions = decodeActions(replay);
    if (!level || !actions) return null;
    const states = playActions(level, actions);
    if (!states) return null;
    const firstSolved = states.findIndex((state) => isSolved(level, state));
    // Une partie s'arrête dès que la grille est remplie : aucune action après.
    if (firstSolved !== -1 && firstSolved !== states.length - 1) return null;
    return { finished: firstSolved !== -1, value: countMoves(actions) };
  },
  bestPossible(key) {
    const level = parseCampaignKey(key, LEVEL_COUNT);
    return level === null ? null : (OPTIMAL[level - 1] ?? null);
  },
};
