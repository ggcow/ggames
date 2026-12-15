import type { ScoreOrder } from '../../../shared/games/game.ts';
import type {
  GameState,
  RaceVoice,
  RaceVoiceRead,
  ReactionNotice,
  RecordEntry,
  Reward,
  SavedRun,
} from '../../../shared/platform/protocol.ts';
import { denseRanks, recordStanding } from '../../../shared/platform/ranking.ts';
import { findReaction, REACTIONS } from '../../../shared/platform/reactions.ts';
import type { ClientGame, GameView, Unmount } from '../../games/client-game.ts';
import { avatar, avatarGroup } from '../avatar.ts';
import { type AppContext, canJoinRace, createGameView, rivalsOn, type ScreenHandle, wonKeys } from '../context.ts';
import { type Child, h, noTranslate, replaceChildren } from '../dom.ts';
import { formatDuration, type Lang } from '../i18n.ts';
import { minutesLeft } from '../level-grid.ts';
import { reactionLabel } from '../reactions.ts';
import { createVoiceRecorder, type VoiceRecorder } from '../recorder.ts';
import type { PlatformStrings } from '../strings.ts';
import { errorMessage, loading, screenHeader, showModal, toast, withName } from '../ui.ts';
import { createVoicePlayer, setPlayButton, type VoicePlayerError } from '../voice-player.ts';
import { renderLiveBoards } from './online.ts';

/** Rangs montrés par le podium d'un niveau. */
const PODIUM_SIZE = 3;

/** Avatars montrés au plus dans le badge du record quand plusieurs joueurs le partagent. */
const BADGE_HOLDERS = 3;

/** Délai avant d'enregistrer une partie en cours, pour ne pas écrire à chaque coup. */
const SAVE_DELAY_MS = 1500;

/**
 * Record de la clé en badge compact pour l'en-tête : avatars de ses détenteurs (plusieurs à égalité) et score,
 * phrase complète en titre. Le toucher ouvre le podium du niveau.
 */
export function recordBadge(
  view: GameView,
  key: string,
  format: ((value: number, lang: Lang) => string) | null,
  t: PlatformStrings,
  bestPossible: number | null,
  openPodium: () => void,
): HTMLElement | null {
  const records = view.state.records[key] ?? [];
  const best = records[0];
  if (!best || !format) return null;
  const holders = records.filter((record) => record.value === best.value);
  const names = holders.map((record) => view.playerName(record.player));
  const value = format(best.value, view.lang);
  const text = t.record(names.join(', '), value);
  return h(
    'button',
    {
      class: 'chip record-badge',
      type: 'button',
      attrs: { title: text, 'aria-label': text },
      on: { click: openPodium },
    },
    best.value === bestPossible ? '💎' : '🏆',
    ...avatarGroup(holders, BADGE_HOLDERS, (record) => avatar(record.player, view.playerName(record.player), 'xs')),
    value,
  );
}

/**
 * Ligne de fin de partie quand le score gagnant atteint le record du niveau : record à soi seul, ou partagé avec
 * les ex æquo nommés. `records` : classement de la clé renvoyé après la partie.
 */
export function recordNote(
  view: GameView,
  records: readonly RecordEntry[],
  value: number,
  order: ScoreOrder,
  t: PlatformStrings,
): HTMLElement | null {
  const others = records.filter((record) => record.player !== view.me);
  const standing = recordStanding(value, others, order);
  if (standing.kind === 'below') return null;
  if (standing.kind === 'record') return h('p', { class: 'record-note' }, '🏆 ', t.levelRecord);
  const names = standing.with.map((player) => view.playerName(player)).join(', ');
  return h('p', { class: 'record-note' }, '🤝 ', ...withName(t.recordShared, names));
}

/** Avatars montrés au plus sur une ligne du classement qui réunit des ex æquo. */
const ROW_HOLDERS = 3;

/**
 * Classement d'une clé : une ligne par rang, qui réunit tous les ex æquo de ce score (rangs « 1, 2 » pour deux
 * premiers à égalité, puis un troisième), un 💎 sur chaque score égal au meilleur possible. `limit` ne garde que les rangs jusqu'à
 * lui (le podium).
 */
export function scoreList(
  records: readonly RecordEntry[],
  view: GameView,
  format: (value: number, lang: Lang) => string,
  bestPossible: number | null,
  limit = Number.POSITIVE_INFINITY,
): HTMLElement {
  const ranks = denseRanks(records, (a, b) => a.value === b.value);
  const groups: { rank: number; value: number; players: RecordEntry['player'][] }[] = [];
  records.forEach((record, index) => {
    const rank = ranks[index] ?? index + 1;
    const last = groups[groups.length - 1];
    if (last?.rank === rank) last.players.push(record.player);
    else if (rank <= limit) groups.push({ rank, value: record.value, players: [record.player] });
  });
  const lines = groups.map(({ rank, value, players }) =>
    h(
      'li',
      { class: players.includes(view.me) ? 'me' : '' },
      noTranslate(h('span', { class: `rank rank-${rank}` }, String(rank))),
      h(
        'span',
        { class: 'score-avatars' },
        ...avatarGroup(players, ROW_HOLDERS, (player) => avatar(player, view.playerName(player), 'xs')),
      ),
      noTranslate(h('span', { class: 'grow' }, players.map((player) => view.playerName(player)).join(', '))),
      h('b', null, value === bestPossible ? '💎 ' : null, format(value, view.lang)),
    ),
  );
  return h('ol', { class: 'scores' }, ...lines);
}

/**
 * Cadre d'une partie, pensé pour un téléphone : en-tête avec le record, aperçus en petit d'au plus deux
 * adversaires en direct, puis son propre plateau en grand, fourni par le jeu.
 * Enregistre la partie à la fin, ou comme abandonnée si le joueur quitte en cours de route.
 */
export function mountPlay(host: HTMLElement, ctx: AppContext, game: ClientGame, key: string): ScreenHandle {
  const { t, api } = ctx;
  const gameId = game.definition.id;
  const liveHost = h('div');
  const recordHost = h('div', { class: 'record' });
  const boardHost = h('div', { class: 'play-host' });
  const reactionHost = h('div', { class: 'reaction-bubbles', attrs: { 'aria-live': 'polite' } });
  const reactionTimers = new Set<ReturnType<typeof setTimeout>>();
  let closeReactions: (() => void) | null = null;
  let view: GameView | null = null;
  let unmountGame: Unmount | null = null;
  let started = Date.now();
  let pending: { replay: string; value: number; memo: string } | null = null;
  /**
   * Course rejointe sur un niveau que sa propre progression n'ouvre pas : fixé au chargement de la partie. La
   * partie en cours s'enregistre quand même ; seul le niveau suivant n'est pas proposé après.
   */
  let joined = false;
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  /** Écritures de la partie en cours, sérialisées pour qu'un enregistrement ne double jamais la partie finie. */
  let saveQueue: Promise<unknown> = Promise.resolve();
  let lastSavedReplay = '';
  let lastSavedMemo = '';
  /** Présence des adversaires déjà affichée, pour ne pas reconstruire les aperçus quand elle ne change pas. */
  let lastRivals = '';

  const format = game.formatValue;
  const bestPossible = game.definition.bestPossible(key);
  const rivals = () => rivalsOn(ctx.live.presence, ctx.me.id, gameId, key);

  const openReactions = () => {
    closeReactions?.();
    const close = showModal(
      [
        h('h3', { class: 'section-title' }, t.reactions),
        h(
          'div',
          { class: 'reaction-grid' },
          ...REACTIONS.map((reaction) =>
            h(
              'button',
              {
                class: `reaction-option ${reaction.kind}`,
                attrs: {
                  'aria-label': reaction.kind === 'emoji' ? reaction.emoji : reactionLabel(reaction.code, ctx.lang),
                },
                on: {
                  click: () => {
                    closeReactions?.();
                    ctx.live.react(gameId, key, reaction.code);
                  },
                },
              },
              reaction.kind === 'emoji' ? reaction.emoji : reactionLabel(reaction.code, ctx.lang),
            ),
          ),
        ),
      ],
      [{ label: t.close }],
    );
    closeReactions = () => {
      closeReactions = null;
      close();
    };
  };

  const reactionButton = h(
    'button',
    {
      class: 'round small reaction-button',
      attrs: { 'aria-label': t.reactions },
      on: { click: openReactions },
    },
    '😀',
  );
  reactionButton.hidden = true;

  const showReaction = (notice: ReactionNotice) => {
    if (notice.game !== gameId || notice.key !== key) return;
    const reaction = findReaction(notice.code);
    if (!reaction) return;
    const label = reactionLabel(notice.code, ctx.lang);
    const bubble = h(
      'div',
      {
        class: `reaction-bubble ${notice.player === ctx.me.id ? 'me' : ''}`,
        attrs: { 'aria-label': `${notice.name} : ${label}` },
      },
      avatar(notice.player, notice.name, 'xs'),
      h('span', { class: reaction.kind === 'emoji' ? 'reaction-emoji' : 'reaction-text' }, label),
    );
    reactionHost.append(bubble);
    while (reactionHost.children.length > 3) reactionHost.firstElementChild?.remove();
    const hide = setTimeout(() => {
      bubble.classList.add('out');
      reactionTimers.delete(hide);
      const remove = setTimeout(() => {
        bubble.remove();
        reactionTimers.delete(remove);
      }, 300);
      reactionTimers.add(remove);
    }, 2600);
    reactionTimers.add(hide);
  };

  const voiceHost = h('div', { class: 'race-voices' });
  voiceHost.hidden = true;
  const recordingHost = h('div', { class: 'race-recording' });
  recordingHost.hidden = true;
  let raceVoices: RaceVoice[] = [];
  /** Notes retirées de son écran par le joueur ; les autres joueurs les gardent. */
  const dismissed = new Set<string>();
  let recording = false;
  let recordingSeconds = 0;
  let disposed = false;

  const playButtons = new Map<string, HTMLButtonElement>();
  const voicePlayer = createVoicePlayer({
    load: (id) => api.raceVoice(id),
    onChange: () => {
      for (const [id, button] of playButtons) setPlayButton(button, voicePlayer.playing === id, t);
    },
    onEnded: (id) => {
      const note = raceVoices.find((item) => item.id === id);
      if (note && note.player !== ctx.me.id) void api.markRaceVoiceRead(id).catch(() => undefined);
    },
    onError: (error: VoicePlayerError) =>
      toast(error.kind === 'playback' ? t.voicePlaybackError : errorMessage(error.error, t)),
  });

  /** Note touchée puis les notes des autres joueurs affichées en dessous. */
  const playFrom = (note: RaceVoice) => {
    if (voicePlayer.playing === note.id) {
      voicePlayer.stop();
      return;
    }
    const later = visibleVoices().filter((item) => item.at > note.at && item.player !== ctx.me.id);
    voicePlayer.play([note.id, ...later.map((item) => item.id)]);
  };

  const raceVoiceRow = (note: RaceVoice) => {
    const mine = note.player === ctx.me.id;
    const play = h(
      'button',
      {
        class: 'voice-play',
        type: 'button',
        attrs: { 'aria-label': t.voicePlay },
        on: { click: () => playFrom(note) },
      },
      '▶',
    );
    playButtons.set(note.id, play);
    setPlayButton(play, voicePlayer.playing === note.id, t);
    return h(
      'div',
      { class: 'race-voice' },
      avatar(note.player, note.name, 'xs'),
      play,
      h('span', { class: 'voice-duration' }, formatDuration(note.durationMs, ctx.lang)),
      mine ? h('small', { class: 'voice-read' }, `${note.readCount}/${note.total}`) : null,
      h(
        'button',
        {
          class: 'voice-dismiss',
          type: 'button',
          attrs: { 'aria-label': t.voiceDismiss },
          on: { click: () => dismissRaceVoice(note.id) },
        },
        '✕',
      ),
    );
  };

  let recorder: VoiceRecorder | null = null;
  let mic: HTMLButtonElement | null = null;
  const renderRecording = () => {
    recordingHost.hidden = !recording;
    if (!recording) return;
    replaceChildren(
      recordingHost,
      h('span', { class: 'recording-time' }, t.voiceTimer(recordingSeconds)),
      h(
        'button',
        {
          class: 'round small voice-send',
          type: 'button',
          attrs: { 'aria-label': t.voiceSend },
          on: { click: () => recorder?.send() },
        },
        '➤',
      ),
    );
  };
  /** Ses propres notes, et celles des autres pas encore écoutées. */
  const visibleVoices = () =>
    raceVoices.filter((note) => !dismissed.has(note.id) && (note.player === ctx.me.id || !note.read));
  const dismissRaceVoice = (id: string) => {
    dismissed.add(id);
    if (voicePlayer.playing === id) voicePlayer.stop();
    renderVoices();
  };
  const renderVoices = () => {
    const visible = visibleVoices();
    playButtons.clear();
    for (const note of visible) voicePlayer.preload(note.id);
    voiceHost.hidden = recording || visible.length === 0;
    replaceChildren(voiceHost, ...visible.map(raceVoiceRow));
  };

  recorder = createVoiceRecorder({
    onRecorded: (blob, duration) => {
      void api.uploadRaceVoice(gameId, key, blob, duration).catch((error: unknown) => toast(errorMessage(error, t)));
    },
    onError: (error) => toast(error === 'permission' ? t.voicePermission : t.voiceTooLong),
    onState: (active, seconds) => {
      recording = active;
      recordingSeconds = seconds;
      if (mic) {
        mic.textContent = active ? '✖' : '🎙';
        mic.setAttribute('aria-label', active ? t.voiceCancel : t.voiceRecord);
        mic.hidden = rivals().length === 0 && !active;
      }
      recordHost.hidden = active;
      reactionButton.hidden = rivals().length === 0 || active;
      renderRecording();
      renderVoices();
    },
  });
  mic = recorder.supported
    ? h(
        'button',
        {
          class: 'round small mic-button',
          type: 'button',
          attrs: { 'aria-label': t.voiceRecord },
          on: {
            click: () => {
              if (recorder?.recording) recorder.cancel();
              else recorder?.start();
            },
          },
        },
        '🎙',
      )
    : null;
  if (mic) mic.hidden = true;
  renderRecording();
  renderVoices();

  const showRaceVoice = (note: RaceVoice) => {
    if (note.game !== gameId || note.key !== key) return;
    if (raceVoices.some((item) => item.id === note.id)) return;
    raceVoices = [...raceVoices, note].sort((a, b) => a.at - b.at);
    renderVoices();
  };

  const showRaceVoiceRead = (read: RaceVoiceRead) => {
    const note = raceVoices.find((item) => item.id === read.id);
    if (!note) return;
    const updated = {
      ...note,
      readCount: read.readCount,
      total: read.total,
      read: note.read || read.player === ctx.me.id,
    };
    raceVoices = raceVoices.map((item) => (item.id === read.id ? updated : item));
    renderVoices();
  };

  const hideRaceVoice = (id: string) => {
    if (!raceVoices.some((item) => item.id === id)) return;
    raceVoices = raceVoices.filter((item) => item.id !== id);
    renderVoices();
  };

  const renderRecord = () =>
    replaceChildren(recordHost, view ? recordBadge(view, key, format, t, bestPossible, openPodium) : null);

  const renderLive = () => {
    const others = rivals();
    reactionButton.hidden = others.length === 0 || recording;
    if (mic) mic.hidden = others.length === 0 && !recording;
    if (others.length === 0) closeReactions?.();
    // Une diffusion peut porter une présence inchangée (croix posées, synchronisation) : reconstruire les
    // aperçus ferait clignoter leur grille. On ne reconstruit que si quelque chose de visible a changé.
    const snapshot = JSON.stringify([...others].sort((a, b) => (a.player < b.player ? -1 : 1)));
    if (snapshot === lastRivals) return;
    lastRivals = snapshot;
    replaceChildren(liveHost, renderLiveBoards(others, ctx, gameId));
  };

  /**
   * Enregistre la partie en cours, ou l'efface si le joueur est revenu au départ. Les écritures passent par une
   * file : la partie finie est envoyée après la dernière sauvegarde, et le serveur efface alors la sauvegarde.
   */
  const saveNow = () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (!pending || (pending.replay === lastSavedReplay && pending.memo === lastSavedMemo)) return;
    const { replay, memo } = pending;
    lastSavedReplay = replay;
    lastSavedMemo = memo;
    const durationMs = Date.now() - started;
    saveQueue = saveQueue
      .then(async () => {
        if (replay === '' && memo === '') await api.clearSavedRun(gameId, key);
        else await api.saveRun(gameId, key, { durationMs, replay, memo });
      })
      .catch(() => undefined);
  };

  const scheduleSave = () => {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      saveNow();
    }, SAVE_DELAY_MS);
  };

  const start = (saved: SavedRun | null = null) => {
    unmountGame?.();
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    started = saved ? Date.now() - saved.durationMs : Date.now();
    pending = null;
    lastSavedReplay = saved?.replay ?? '';
    lastSavedMemo = saved?.memo ?? '';
    unmountGame = game.mountPlay(boardHost, {
      key,
      lang: ctx.lang,
      ...(saved ? { resume: saved } : {}),
      progress: ({ state, value, replay, memo }) => {
        pending = { replay, value, memo: memo ?? '' };
        ctx.live.setActivity({ type: 'activity', game: gameId, key, state, value });
        scheduleSave();
      },
      finish: ({ status, replay }) => {
        pending = null;
        if (saveTimer) {
          clearTimeout(saveTimer);
          saveTimer = null;
        }
        const durationMs = Date.now() - started;
        saveQueue = saveQueue
          .then(() => api.submitRun(gameId, { key, status, durationMs, replay }))
          .then(({ run, records, reward, balances, celebration }) => {
            // Le compte de l'accueil est le même objet : ses soldes suivent sans recharger la session.
            ctx.me.coins = balances.coins;
            ctx.me.diamonds = balances.diamonds;
            const result = () => showResult(status === 'won', run.value, records, reward);
            // La célébration passe d'abord ; le bilan avec niveau suivant, rejouer et quitter vient ensuite.
            const pending = celebration ? ctx.celebrate?.(celebration) : undefined;
            if (pending) void pending.then(result);
            else result();
          })
          .catch((error: unknown) => toast(errorMessage(error, t)));
      },
    });
  };

  const onHide = () => {
    if (document.visibilityState === 'hidden') saveNow();
  };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', saveNow);

  /** Classement de la clé, affiché seulement pour un jeu qui a des scores. */
  const leaderboard = (records: RecordEntry[], value: number): Child[] => {
    if (!format || !view) return [];
    return [
      h('p', { class: 'modal-value' }, format(value, ctx.lang)),
      h('h3', { class: 'section-title' }, t.leaderboard),
      scoreList(records, view, format, bestPossible),
    ];
  };

  /** Podium du niveau : les trois premiers rangs, ex æquo compris. */
  const openPodium = () => {
    if (!format || !view) return;
    showModal(
      [
        h('div', { class: 'modal-emoji' }, '🏆'),
        h('h2', null, game.keyLabel(key, ctx.lang)),
        scoreList(view.state.records[key] ?? [], view, format, bestPossible, PODIUM_SIZE),
      ],
      [{ label: t.close }],
    );
  };

  /** Vrai si le joueur a perdu `target` trop récemment pour le rejouer. */
  const coolingDown = (target: string): boolean => (view?.state.lockedUntil[target] ?? 0) > Date.now();

  /**
   * Niveau suivant, proposé seulement si sa propre progression l'ouvre après cette partie et qu'il n'est pas
   * bloqué par une défaite. Jamais après une course rejointe : elle ne fait pas avancer la progression.
   */
  const nextAfter = (won: boolean): string | null => {
    if (!view || joined) return null;
    const next = game.nextKey(key, view);
    const keys = wonKeys(view.state, ctx.me.id);
    if (won) keys.add(key);
    return next !== null && game.definition.isUnlocked(next, keys) && !coolingDown(next) ? next : null;
  };

  /** Récompense gagnée, affichée dans la modale de victoire : pièces toujours, diamants seulement s'il y en a. */
  const rewardNote = (reward: Reward): Child =>
    h(
      'p',
      { class: 'reward-note' },
      t.rewardCoins(reward.coins),
      reward.diamonds > 0 ? ` · ${t.rewardDiamonds(reward.diamonds)}` : null,
    );

  const showResult = (won: boolean, value: number, records: RecordEntry[], reward: Reward) => {
    // Une défaite qui bloque le niveau ne propose pas de le rejouer, mais propose le suivant s'il est ouvert.
    const cooldown = won ? 0 : game.definition.lossCooldownMs;
    const next = won || cooldown > 0 ? nextAfter(won) : null;
    const perfect = won && value === bestPossible;
    showModal(
      [
        h('div', { class: 'modal-emoji' }, perfect ? '💎' : won ? '🎉' : '😵'),
        h('h2', null, won ? t.won : t.lost),
        won ? rewardNote(reward) : null,
        perfect ? h('p', { class: 'perfect-note' }, t.perfect) : null,
        cooldown > 0 ? h('p', { class: 'muted' }, t.cooldownHint(minutesLeft(cooldown))) : null,
        won && format && view ? recordNote(view, records, value, game.definition.scoreOrder, t) : null,
        ...leaderboard(records, value),
      ],
      [
        ...(next
          ? [{ label: t.next, primary: true, action: () => ctx.navigate({ name: 'play', game: gameId, key: next }) }]
          : []),
        // Rejouer le même niveau, gagné ou non : pour améliorer son score sans repasser par la grille.
        ...(cooldown > 0 ? [] : [{ label: t.playAgain, primary: next === null, action: start }]),
        {
          label: t.back,
          primary: cooldown > 0 && next === null,
          action: () => ctx.navigate({ name: 'game', game: gameId }),
        },
      ],
    );
  };

  /**
   * Jouable : débloquée par sa progression, déjà gagnée, ou rejointe en direct auprès d'un ami tant que la
   * course n'est pas complète.
   */
  const canPlay = (state: GameState) => {
    const won = wonKeys(state, ctx.me.id);
    return game.definition.isUnlocked(key, won) || won.has(key) || canJoinRace(rivals().length, game.raceSize);
  };

  const showCooldown = (until: number) =>
    replaceChildren(
      host,
      screenHeader(game.keyLabel(key, ctx.lang), () => ctx.navigate({ name: 'game', game: gameId }), t),
      h(
        'div',
        { class: 'empty' },
        h('span', { class: 'empty-icon' }, '⏳'),
        h('h2', null, t.cooldown),
        h('p', { class: 'muted' }, t.cooldownHint(minutesLeft(until - Date.now()))),
      ),
    );

  const showLocked = () =>
    replaceChildren(
      host,
      screenHeader(game.keyLabel(key, ctx.lang), () => ctx.navigate({ name: 'game', game: gameId }), t),
      h(
        'div',
        { class: 'empty' },
        h('span', { class: 'empty-icon' }, '🔒'),
        h('h2', null, t.locked),
        h('p', { class: 'muted' }, rivals().length >= game.raceSize ? t.raceFull(game.raceSize) : t.lockedHint),
      ),
    );

  const load = () =>
    Promise.all([api.game(gameId), api.savedRun(gameId, key).catch(() => null)])
      .then(([state, saved]: [GameState, SavedRun | null]) => {
        const first = view === null;
        view = createGameView(state, ctx.me.id, ctx.lang);
        renderRecord();
        if (!first) return;
        const until = state.lockedUntil[key];
        if (until !== undefined && coolingDown(key)) return showCooldown(until);
        if (!canPlay(state)) return showLocked();
        joined = !game.definition.isUnlocked(key, wonKeys(state, ctx.me.id));
        replaceChildren(
          host,
          screenHeader(
            game.keyLabel(key, ctx.lang),
            () => ctx.navigate({ name: 'game', game: gameId }),
            t,
            recordHost,
            reactionButton,
            recordingHost,
            mic,
          ),
          liveHost,
          h('div', { class: 'race-overlay' }, voiceHost, reactionHost),
          boardHost,
        );
        renderLive();
        start(saved && (saved.replay !== '' || saved.memo !== '') ? saved : null);
        const startedAt = Date.now();
        void api
          .raceVoices(gameId, key)
          .then((notes) => {
            if (disposed) return;
            const known = new Set(notes.map((note) => note.id));
            const live = raceVoices.filter((note) => note.at > startedAt - 60_000 && !known.has(note.id));
            raceVoices = [...notes, ...live].sort((a, b) => a.at - b.at);
            renderVoices();
          })
          .catch(() => undefined);
      })
      .catch((error: unknown) => toast(errorMessage(error, t)));

  loading(host, t);
  void load();
  return {
    onDataChanged: () => void load(),
    onPresenceChanged: renderLive,
    onReaction: showReaction,
    onRaceVoice: showRaceVoice,
    onRaceVoiceRead: showRaceVoiceRead,
    onRaceVoiceGone: hideRaceVoice,
    dispose: () => {
      disposed = true;
      saveNow();
      recorder?.dispose();
      voicePlayer.dispose();
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', saveNow);
      unmountGame?.();
      closeReactions?.();
      for (const timer of reactionTimers) clearTimeout(timer);
      reactionTimers.clear();
      ctx.live.setActivity({ type: 'idle' });
    },
  };
}
