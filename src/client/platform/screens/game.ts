import type { GameState, PlayerProgress } from '../../../shared/platform/protocol.ts';
import { denseRanks } from '../../../shared/platform/ranking.ts';
import type { ClientGame } from '../../games/client-game.ts';
import { avatar } from '../avatar.ts';
import { chatScreen } from '../chat-panel.ts';
import { type AppContext, createGameView, type ScreenHandle } from '../context.ts';
import { h, noTranslate, replaceChildren } from '../dom.ts';
import { gameIcon } from '../game-icon.ts';
import { formatDuration } from '../i18n.ts';
import { currentPage, nextCooldownChange, playerPositions, renderLevelGrid } from '../level-grid.ts';
import { backButton, errorMessage, loading, section, toast } from '../ui.ts';
import { renderOnline } from './online.ts';

/** Page d'un jeu : grille des niveaux, joueurs en ligne, classement des joueurs. */
export function mountGame(host: HTMLElement, ctx: AppContext, game: ClientGame): ScreenHandle {
  const { t, api } = ctx;
  const gameId = game.definition.id;
  let state: GameState | null = null;
  let page: number | null = null;
  let refresh: ReturnType<typeof setTimeout> | null = null;
  const onlineHost = h('div');
  const gridHost = h('div');
  const screen = chatScreen(ctx);

  // La liste En ligne montre tous les joueurs connectés, quel que soit leur jeu : on rejoint un ami en partie
  // depuis n'importe quelle page.
  const others = () => ctx.live.presence.filter((p) => p.player !== ctx.me.id);

  const renderGrid = () => {
    if (!state) return;
    const now = Date.now();
    // Un niveau bloqué après une défaite affiche les minutes qui restent, puis se rouvre de lui-même.
    if (refresh) clearTimeout(refresh);
    const delay = nextCooldownChange(state.lockedUntil, now);
    refresh = delay === null ? null : setTimeout(renderGrid, delay);
    const view = createGameView(state, ctx.me.id, ctx.lang);
    const progress = game.levelProgress(view, ctx.me.id);
    const played = new Set(state.progress.map((entry) => entry.player));
    page ??= currentPage(progress);
    replaceChildren(
      gridHost,
      renderLevelGrid({
        progress,
        page,
        tile: (level) => game.levelTile(level, view),
        positions: playerPositions({
          players: state.players,
          online: ctx.live.presence,
          gameId,
          me: ctx.me.id,
          currentOf: (player) => game.levelProgress(view, player).current,
          played: (player) => played.has(player),
          levelOf: (key) => game.levelOf(key),
        }),
        raceSize: game.raceSize,
        lockedUntil: state.lockedUntil,
        now,
        t,
        onPage: (next) => {
          page = next;
          renderGrid();
        },
        onPlay: (key) => ctx.navigate({ name: 'play', game: gameId, key }),
      }),
    );
  };

  const renderPresence = () => {
    replaceChildren(onlineHost, renderOnline(others(), ctx));
    renderGrid();
  };

  const hero = (current: GameState) => {
    const mine = current.progress.find((p) => p.player === ctx.me.id);
    return h(
      'div',
      { class: `game-hero theme-${gameId}` },
      h('span', { class: 'game-icon' }, gameIcon(game.icon)),
      h(
        'div',
        { class: 'game-text' },
        h('strong', null, game.name[ctx.lang]),
        h('small', null, mine ? t.levelsDone(mine.completed) : game.tagline[ctx.lang]),
      ),
      backButton(() => ctx.navigate({ name: 'hub' }), t),
    );
  };

  const playerRow = (progress: PlayerProgress, rank: number, names: Map<string, string>) =>
    h(
      'button',
      {
        class: `rank-row ${progress.player === ctx.me.id ? 'me' : ''}`,
        on: { click: () => ctx.navigate({ name: 'player', game: gameId, player: progress.player }) },
      },
      noTranslate(h('span', { class: `rank rank-${rank}` }, String(rank))),
      avatar(progress.player, names.get(progress.player) ?? '?', 'sm'),
      h(
        'span',
        { class: 'rank-text' },
        noTranslate(h('strong', null, names.get(progress.player) ?? '?')),
        h('small', null, `${t.runsCount(progress.runs)} · ${formatDuration(progress.playTimeMs, ctx.lang)}`),
      ),
      h(
        'span',
        { class: 'rank-score' },
        noTranslate(h('strong', null, String(progress.completed))),
        h('small', null, t.levelsShort),
      ),
    );

  const renderPlayers = (current: GameState) => {
    if (current.progress.length === 0) return h('p', { class: 'muted empty-line' }, t.noRuns);
    const names = new Map(current.players.map((p) => [p.id, p.name]));
    const ranks = denseRanks(current.progress, (a, b) => a.completed === b.completed);
    return h('div', { class: 'rank-list' }, ...current.progress.map((p, i) => playerRow(p, ranks[i] ?? i + 1, names)));
  };

  const render = () => {
    if (!state) return loading(host, t);
    screen.show(host);
    replaceChildren(screen.content, hero(state), section(t.levels, gridHost));
    replaceChildren(screen.side, section(t.online, onlineHost), section(t.players, renderPlayers(state)));
    renderPresence();
  };

  const load = () =>
    api
      .game(gameId)
      .then((loaded) => {
        state = loaded;
        render();
      })
      .catch((error: unknown) => toast(errorMessage(error, t)));

  render();
  void load();
  return {
    onDataChanged: () => void load(),
    onPresenceChanged: renderPresence,
    dispose: () => {
      if (refresh) clearTimeout(refresh);
      screen.dispose();
    },
  };
}
