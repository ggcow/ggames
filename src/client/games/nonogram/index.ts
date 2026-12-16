// Jeu Nonogrammes branché sur la plateforme : campagne de niveaux, écrans de jeu et de replay.

import { nonogram, startLevel } from '../../../shared/games/nonogram/definition.ts';
import { LEVEL_COUNT, parseLiveState } from '../../../shared/games/nonogram/rules.ts';
import { RACE_SIZE } from '../../platform/context.ts';
import { h } from '../../platform/dom.ts';
import { campaignMethods } from '../campaign.ts';
import type { ClientGame } from '../client-game.ts';
import { renderMiniBoard } from './board.ts';
import { mountNonogramPlay } from './play.ts';
import { mountNonogramReplay } from './replay.ts';
import { nonogramStatus } from './status.ts';
import { NONOGRAM_STRINGS } from './strings.ts';

export const nonogramClient: ClientGame = {
  definition: nonogram,
  name: { fr: NONOGRAM_STRINGS.fr.name, zh: NONOGRAM_STRINGS.zh.name },
  tagline: { fr: NONOGRAM_STRINGS.fr.tagline, zh: NONOGRAM_STRINGS.zh.tagline },
  icon: { kind: 'emoji', emoji: '🧩' },
  ...campaignMethods(
    (level, lang) => NONOGRAM_STRINGS[lang].level(level),
    // Seule la réussite compte : ni score, ni classement par score, ni record.
    null,
    nonogram,
    LEVEL_COUNT,
  ),

  raceSize: RACE_SIZE,

  renderLiveState(state) {
    const live = parseLiveState(state);
    return live ? renderMiniBoard(live) : null;
  },

  liveStatus(state) {
    const live = parseLiveState(state);
    return live ? nonogramStatus(live) : null;
  },

  mountPlay(host, ctx) {
    const level = startLevel(ctx.key);
    if (!level) {
      host.replaceChildren(h('p', { class: 'muted center' }, '?'));
      return () => undefined;
    }
    return mountNonogramPlay(host, {
      level,
      ...(ctx.resume === undefined ? {} : { resume: ctx.resume.replay }),
      strings: NONOGRAM_STRINGS[ctx.lang],
      onProgress: ctx.progress,
      onWin: (replay) => ctx.finish({ status: 'won', replay }),
    });
  },

  mountReplay(host, ctx) {
    const level = startLevel(ctx.key);
    if (!level) return () => undefined;
    return mountNonogramReplay(host, level, ctx.replay);
  },
};
