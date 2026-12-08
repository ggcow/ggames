// Jeu Pandas branché sur la plateforme : campagne de niveaux, écrans de jeu et de replay.

import { pandas, startGrid } from '../../../shared/games/pandas/definition.ts';
import { LEVEL_COUNT, parseLiveState } from '../../../shared/games/pandas/rules.ts';
import { h } from '../../platform/dom.ts';
import { campaignMethods } from '../campaign.ts';
import type { ClientGame } from '../client-game.ts';
import { RACE_SIZE, renderMiniGrid } from './board.ts';
import { mountPandasPlay } from './play.ts';
import { mountPandasReplay } from './replay.ts';
import { pandasStatus } from './status.ts';
import { PANDAS_STRINGS } from './strings.ts';

export const pandasClient: ClientGame = {
  definition: pandas,
  name: { fr: PANDAS_STRINGS.fr.name, zh: PANDAS_STRINGS.zh.name },
  tagline: { fr: PANDAS_STRINGS.fr.tagline, zh: PANDAS_STRINGS.zh.tagline },
  icon: { kind: 'emoji', emoji: '🐼' },
  ...campaignMethods(
    (level, lang) => PANDAS_STRINGS[lang].level(level),
    // Seule la réussite compte : ni score, ni classement par score, ni record.
    null,
    pandas,
    LEVEL_COUNT,
  ),

  raceSize: RACE_SIZE,

  renderLiveState(state) {
    const live = parseLiveState(state);
    return live ? renderMiniGrid(live) : null;
  },

  // Une seule vie : rien à montrer à côté du nom, l'aperçu dit « Impasse » après l'erreur.
  liveTag: () => null,

  liveStatus(state, value) {
    const live = parseLiveState(state);
    return live ? pandasStatus(live, value) : null;
  },

  mountPlay(host, ctx) {
    const grid = startGrid(ctx.key);
    if (!grid) {
      host.replaceChildren(h('p', { class: 'muted center' }, '?'));
      return () => undefined;
    }
    return mountPandasPlay(host, {
      grid,
      ...(ctx.resume === undefined ? {} : { resume: ctx.resume.replay, memo: ctx.resume.memo }),
      strings: PANDAS_STRINGS[ctx.lang],
      onProgress: ctx.progress,
      onWin: (replay) => ctx.finish({ status: 'won', replay }),
      onLose: (replay) => ctx.finish({ status: 'lost', replay }),
    });
  },

  mountReplay(host, ctx) {
    const grid = startGrid(ctx.key);
    if (!grid) return () => undefined;
    return mountPandasReplay(host, grid, ctx.replay);
  },
};
