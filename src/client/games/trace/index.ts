// Jeu Tracé branché sur la plateforme : campagne de niveaux, écrans de jeu et de replay.

import { parseCampaignKey } from '../../../shared/games/campaign.ts';
import { levelOf, startLevel, trace } from '../../../shared/games/trace/definition.ts';
import { LEVEL_COUNT, type Level, type LiveView, parseLiveState } from '../../../shared/games/trace/rules.ts';
import { RACE_SIZE } from '../../platform/context.ts';
import { h } from '../../platform/dom.ts';
import { campaignMethods } from '../campaign.ts';
import type { ClientGame } from '../client-game.ts';
import { renderMiniBoard } from './board.ts';
import { mountTracePlay } from './play.ts';
import { mountTraceReplay } from './replay.ts';
import { traceStatus } from './status.ts';
import { TRACE_STRINGS } from './strings.ts';

/** Vue en direct cohérente avec le niveau qu'elle désigne, ou `null`. */
function liveFor(state: string): { level: Level; live: LiveView } | null {
  const live = parseLiveState(state);
  const level = live ? levelOf(live.level) : null;
  if (!live || !level || live.size !== level.size) return null;
  if (!live.filled[level.start]) return null;
  if (level.walls.some((wall, cell) => wall && live.filled[cell])) return null;
  return { level, live };
}

export const traceClient: ClientGame = {
  definition: trace,
  name: { fr: TRACE_STRINGS.fr.name, zh: TRACE_STRINGS.zh.name },
  tagline: { fr: TRACE_STRINGS.fr.tagline, zh: TRACE_STRINGS.zh.tagline },
  icon: { kind: 'emoji', emoji: '🐍' },
  ...campaignMethods(
    (level, lang) => TRACE_STRINGS[lang].level(level),
    (value, lang) => TRACE_STRINGS[lang].moves(value),
    trace,
    LEVEL_COUNT,
  ),

  raceSize: RACE_SIZE,

  renderLiveState(state) {
    const found = liveFor(state);
    return found ? renderMiniBoard(found.level, found.live) : null;
  },

  liveStatus(state, value) {
    const found = liveFor(state);
    return found ? traceStatus(found.level, found.live, value) : null;
  },

  mountPlay(host, ctx) {
    const number = parseCampaignKey(ctx.key, LEVEL_COUNT);
    const level = startLevel(ctx.key);
    if (!level || number === null) {
      host.replaceChildren(h('p', { class: 'muted center' }, '?'));
      return () => undefined;
    }
    return mountTracePlay(host, {
      number,
      level,
      ...(ctx.resume === undefined ? {} : { resume: ctx.resume.replay }),
      strings: TRACE_STRINGS[ctx.lang],
      onProgress: ctx.progress,
      onWin: (replay) => ctx.finish({ status: 'won', replay }),
    });
  },

  mountReplay(host, ctx) {
    const level = startLevel(ctx.key);
    if (!level) return () => undefined;
    return mountTraceReplay(host, level, ctx.replay);
  },
};
