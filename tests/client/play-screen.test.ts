import { afterEach, describe, expect, it, vi } from 'vitest';
import { pandasClient } from '../../src/client/games/pandas/index.ts';
import { encodeMarks } from '../../src/client/games/pandas/play.ts';
import { ApiClient } from '../../src/client/platform/api.ts';
import { ChatStore } from '../../src/client/platform/chat.ts';
import type { AppContext } from '../../src/client/platform/context.ts';
import { Installer } from '../../src/client/platform/install.ts';
import { LiveClient } from '../../src/client/platform/live.ts';
import { mountPlay } from '../../src/client/platform/screens/play.ts';
import { createLocalStore } from '../../src/client/platform/storage.ts';
import { PLATFORM_STRINGS } from '../../src/client/platform/strings.ts';
import { closeModals } from '../../src/client/platform/ui.ts';
import { encodeActions as encodePandas } from '../../src/shared/games/pandas/definition.ts';
import type { Account, GameState, Presence, SavedRun, SubmitRunResponse } from '../../src/shared/platform/protocol.ts';
import { pandasLevel, pandasSolution } from '../support/pandas.ts';

const me: Account = { id: 'abc123', name: 'Léa', created: 1, login: 'lea', avatar: '🐶', coins: 0, diamonds: 0 };
const state: GameState = { players: [me], progress: [], records: {}, lockedUntil: {} };
const won: SubmitRunResponse = {
  run: { id: 'r1', game: 'pandas', key: 'c:1', player: me.id, status: 'won', value: 5, durationMs: 1, ended: 1 },
  records: [{ player: me.id, value: 5, run: 'r1' }],
  reward: { coins: 10, diamonds: 3, reasons: ['perfect', 'record', 'firstWin'] },
  balances: { coins: 10, diamonds: 3 },
  celebration: {
    player: me.id,
    name: me.name,
    game: 'pandas',
    key: 'c:1',
    reason: 'perfect',
    animation: 'base',
    at: 1,
  },
};

/** Présence figée : les joueurs en direct que voit l'écran, sans connexion. */
class StaticLive extends LiveClient {
  readonly racers: readonly Presence[];

  constructor(online: readonly Presence[]) {
    super(() => {
      throw new Error('pas de connexion dans ce test');
    }, 'ws://test');
    this.racers = online;
  }

  override get presence(): readonly Presence[] {
    return this.racers;
  }
}

/** Requête vue par l'API simulée, pour vérifier ce que l'écran enregistre. */
interface RequestLog {
  method: string;
  path: string;
  body: string | null;
}

/** Contexte réel, sans réseau : l'API simulée sert la partie, la sauvegarde et accepte la victoire. */
function context(
  navigate: (route: unknown) => void,
  online: readonly Presence[] = [],
  game = state,
  saved: SavedRun | null = null,
  requests: RequestLog[] = [],
): AppContext {
  const api = new ApiClient(
    vi.fn(async (input: string, init: RequestInit) => {
      const path = new URL(input, 'https://test.local').pathname;
      requests.push({ method: init.method ?? 'GET', path, body: init.body as string | null });
      if (path === '/api/games/pandas') return new Response(JSON.stringify(game));
      if (path === '/api/games/pandas/runs') return new Response(JSON.stringify(won));
      if (path.startsWith('/api/games/pandas/saves/')) {
        if (init.method === 'PUT') return new Response(JSON.stringify(JSON.parse(init.body as string)));
        if (init.method === 'DELETE') return new Response(JSON.stringify(true));
        return new Response(JSON.stringify(saved));
      }
      return new Response(JSON.stringify([]));
    }),
  );
  return {
    api,
    live: new StaticLive(online),
    chat: new ChatStore(api, createLocalStore(null), me.id),
    installer: new Installer({ userAgent: '', standalone: true }),
    lang: 'fr',
    t: PLATFORM_STRINGS.fr,
    me,
    navigate,
    setLang: vi.fn(),
    setMe: vi.fn(),
    logout: vi.fn(async () => undefined),
  };
}

/** Première case hors de la solution d'un niveau : y tenter un panda perd la partie. */
const firstMiss = (grid: ReturnType<typeof pandasLevel>): number => {
  const solution = new Set(pandasSolution(grid));
  let cell = 0;
  while (solution.has(cell)) cell++;
  return cell;
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Tente un panda sur chaque case : trois touchers enchaînés, puis une pause avant la case suivante. */
function attemptAll(host: HTMLElement, cells: readonly number[]): void {
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now');
  cells.forEach((cell, index) => {
    clock.mockReturnValue(now + index * 1000);
    for (let tap = 0; tap < 3; tap++) host.querySelectorAll<HTMLButtonElement>('.pd-cell')[cell]?.click();
  });
  clock.mockRestore();
}

describe('fin de partie', () => {
  afterEach(closeModals);

  it('propose de rejouer le niveau gagné, qui repart d’une grille vide', async () => {
    const navigate = vi.fn();
    const host = document.createElement('div');
    const ctx = context(navigate);
    let release = (): void => undefined;
    const celebrate = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    ctx.celebrate = celebrate;
    mountPlay(host, ctx, pandasClient, 'c:1');
    await settle();
    attemptAll(host, pandasSolution(pandasLevel(1)));
    await settle();
    expect(celebrate).toHaveBeenCalledWith(won.celebration);
    // Le bilan attend la fin de la célébration.
    expect(document.querySelector('.modal h2')).toBeNull();
    release();
    await settle();
    expect(document.querySelector('.modal h2')?.textContent).toBe(PLATFORM_STRINGS.fr.won);
    expect(document.querySelector('.modal-box')?.textContent).toContain(PLATFORM_STRINGS.fr.rewardCoins(10));
    expect(document.querySelector('.modal-box')?.textContent).toContain(PLATFORM_STRINGS.fr.rewardDiamonds(3));
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('.modal-buttons button')];
    expect(buttons.map((button) => button.textContent)).toEqual(['Suivant', '⟲ Rejouer', '← Retour']);
    buttons[1]?.click();
    expect(document.querySelector('.modal')).toBeNull();
    expect(host.querySelectorAll('.pd-cell.panda')).toHaveLength(0);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('bloque le niveau après une erreur : pas de Rejouer, mais le niveau suivant, encore ouvert', async () => {
    const navigate = vi.fn();
    const host = document.createElement('div');
    mountPlay(host, context(navigate), pandasClient, 'c:1');
    await settle();
    // Case 0 : hors de la solution du niveau 1.
    attemptAll(host, [0]);
    await settle();
    expect(document.querySelector('.modal h2')?.textContent).toBe(PLATFORM_STRINGS.fr.lost);
    expect(document.querySelector('.modal-box')?.textContent).toContain(PLATFORM_STRINGS.fr.cooldownHint(30));
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('.modal-buttons button')];
    expect(buttons.map((button) => button.textContent)).toEqual(['Suivant', '← Retour']);
    buttons[0]?.click();
    expect(navigate).toHaveBeenCalledWith({ name: 'play', game: 'pandas', key: 'c:2' });
  });

  it('ne propose pas un niveau suivant lui-même bloqué', async () => {
    const host = document.createElement('div');
    const blocked = { ...state, lockedUntil: { 'c:2': Date.now() + 60_000 } };
    mountPlay(host, context(vi.fn(), [], blocked), pandasClient, 'c:1');
    await settle();
    attemptAll(host, [0]);
    await settle();
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('.modal-buttons button')];
    expect(buttons.map((button) => button.textContent)).toEqual(['← Retour']);
    expect(buttons[0]?.classList.contains('primary')).toBe(true);
  });
});

describe('partie en cours', () => {
  const solution = pandasSolution(pandasLevel(1));

  it('reprend la grille conservée au lieu de repartir de zéro', async () => {
    const first = solution[0];
    if (first === undefined) throw new Error('solution attendue');
    const replay = encodePandas([first]);
    const host = document.createElement('div');
    const requests: RequestLog[] = [];
    mountPlay(
      host,
      context(vi.fn(), [], state, { durationMs: 5000, replay, memo: encodeMarks(new Set([6])) }, requests),
      pandasClient,
      'c:1',
    );
    await settle();
    expect(host.querySelectorAll('.pd-cell.panda')).toHaveLength(1);
    expect(host.querySelectorAll<HTMLButtonElement>('.pd-cell')[6]?.textContent).toBe('✕');
    expect(requests.some((request) => request.path === '/api/games/pandas/saves/c%3A1')).toBe(true);
  });

  it('reprend une partie dont seules les croix ont été enregistrées', async () => {
    const host = document.createElement('div');
    mountPlay(
      host,
      context(vi.fn(), [], state, { durationMs: 5000, replay: '', memo: encodeMarks(new Set([6])) }),
      pandasClient,
      'c:1',
    );
    await settle();
    expect(host.querySelectorAll('.pd-cell.panda')).toHaveLength(0);
    expect(host.querySelectorAll<HTMLButtonElement>('.pd-cell')[6]?.textContent).toBe('✕');
  });

  it('enregistre une croix seule, sans tentative, pour la retrouver à la reprise', async () => {
    const host = document.createElement('div');
    const requests: RequestLog[] = [];
    const screen = mountPlay(host, context(vi.fn(), [], state, null, requests), pandasClient, 'c:1');
    await settle();
    host.querySelectorAll<HTMLButtonElement>('.pd-cell')[6]?.click();
    expect(host.querySelectorAll<HTMLButtonElement>('.pd-cell')[6]?.textContent).toBe('✕');
    screen.dispose?.();
    await vi.waitFor(() =>
      expect(requests.some((request) => request.method === 'PUT' && request.path.endsWith('/saves/c%3A1'))).toBe(true),
    );
    const put = requests.find((request) => request.method === 'PUT' && request.path.endsWith('/saves/c%3A1'));
    expect(JSON.parse(put?.body ?? 'null')).toEqual({
      durationMs: expect.any(Number),
      replay: '',
      memo: '6',
    });
  });

  it('enregistre la partie quittée en cours, sans la compter abandonnée', async () => {
    const first = solution[0];
    if (first === undefined) throw new Error('solution attendue');
    const host = document.createElement('div');
    const requests: RequestLog[] = [];
    const screen = mountPlay(host, context(vi.fn(), [], state, null, requests), pandasClient, 'c:1');
    await settle();
    attemptAll(host, [first]);
    screen.dispose?.();
    await vi.waitFor(() =>
      expect(requests.some((request) => request.method === 'PUT' && request.path.endsWith('/saves/c%3A1'))).toBe(true),
    );
    const put = requests.find((request) => request.method === 'PUT' && request.path.endsWith('/saves/c%3A1'));
    expect(JSON.parse(put?.body ?? 'null')).toEqual({
      durationMs: expect.any(Number),
      replay: encodePandas([first]),
      memo: '',
    });
    expect(requests.some((request) => request.path.endsWith('/runs'))).toBe(false);
  });
});

describe('niveau bloqué', () => {
  it('n’ouvre pas la grille d’un niveau perdu il y a peu, et dit dans combien de minutes il se rejoue', async () => {
    const host = document.createElement('div');
    const blocked = { ...state, lockedUntil: { 'c:1': Date.now() + 2 * 60_000 + 30_000 } };
    mountPlay(host, context(vi.fn(), [], blocked), pandasClient, 'c:1');
    await settle();
    expect(host.querySelector('.pd-cell')).toBeNull();
    expect(host.querySelector('.empty h2')?.textContent).toBe(PLATFORM_STRINGS.fr.cooldown);
    expect(host.textContent).toContain(PLATFORM_STRINGS.fr.cooldownHint(3));
  });

  it('ouvre la grille une fois le blocage échu', async () => {
    const host = document.createElement('div');
    const expired = { ...state, lockedUntil: { 'c:1': Date.now() - 1 } };
    mountPlay(host, context(vi.fn(), [], expired), pandasClient, 'c:1');
    await settle();
    expect(host.querySelector('.pd-cell')).not.toBeNull();
  });
});

describe('course rejointe', () => {
  afterEach(closeModals);

  const racers = (count: number): Presence[] =>
    ['p1', 'p2', 'p3', 'p4'].slice(0, count).map((player) => ({
      player,
      name: player,
      game: 'pandas',
      key: 'c:5',
      state: null,
      value: 0,
    }));

  it('rejoint aux Pandas un niveau verrouillé où trois amis font déjà la course, avec leurs trois aperçus', async () => {
    const host = document.createElement('div');
    mountPlay(host, context(vi.fn(), racers(3)), pandasClient, 'c:5');
    await settle();
    expect(host.querySelectorAll('.live-board')).toHaveLength(3);
    expect(host.querySelector('.pd-cell')).not.toBeNull();
  });

  it('ne reconstruit pas les aperçus quand la présence n’a pas changé', async () => {
    const host = document.createElement('div');
    const screen = mountPlay(host, context(vi.fn(), racers(2)), pandasClient, 'c:5');
    await settle();
    const board = host.querySelector('.live-board');
    expect(board).not.toBeNull();
    screen.onPresenceChanged?.();
    expect(host.querySelector('.live-board')).toBe(board);
  });

  it('ne propose pas le niveau suivant après une course rejointe, même gagnée', async () => {
    // Niveau 5 déjà gagné en course : ouverts 1, 2, 3 et le 5, que la fin du 4 rejoint ne doit pas proposer.
    const records = { 'c:5': [{ player: me.id, value: 0, run: 'r5' }] };
    const online = racers(1).map((presence) => ({ ...presence, key: 'c:4' }));
    const host = document.createElement('div');
    mountPlay(host, context(vi.fn(), online, { ...state, records }), pandasClient, 'c:4');
    await settle();
    attemptAll(host, pandasSolution(pandasLevel(4)));
    await settle();
    expect(document.querySelector('.modal h2')?.textContent).toBe(PLATFORM_STRINGS.fr.won);
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('.modal-buttons button')];
    expect(buttons.map((button) => button.textContent)).toEqual(['⟲ Rejouer', '← Retour']);
  });

  it('ne propose pas le niveau suivant après une course rejointe perdue', async () => {
    // Niveaux 2, 3 et 7 gagnés : ouverts 1, 4, 5 et le 7. Le 6, rejoint puis perdu, ne propose pas le 7.
    const records = Object.fromEntries(
      ['c:2', 'c:3', 'c:7'].map((key) => [key, [{ player: me.id, value: 0, run: key }]]),
    );
    const online = racers(1).map((presence) => ({ ...presence, key: 'c:6' }));
    const host = document.createElement('div');
    mountPlay(host, context(vi.fn(), online, { ...state, records }), pandasClient, 'c:6');
    await settle();
    attemptAll(host, [firstMiss(pandasLevel(6))]);
    await settle();
    expect(document.querySelector('.modal h2')?.textContent).toBe(PLATFORM_STRINGS.fr.lost);
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('.modal-buttons button')];
    expect(buttons.map((button) => button.textContent)).toEqual(['← Retour']);
  });

  it('enregistre croix et pandas d’une course rejointe, comme toute partie en cours', async () => {
    const host = document.createElement('div');
    const requests: RequestLog[] = [];
    const screen = mountPlay(host, context(vi.fn(), racers(1), state, null, requests), pandasClient, 'c:5');
    await settle();
    const first = pandasSolution(pandasLevel(5))[0];
    if (first === undefined) throw new Error('solution attendue');
    const markCell = firstMiss(pandasLevel(5));
    host.querySelectorAll<HTMLButtonElement>('.pd-cell')[markCell]?.click();
    attemptAll(host, [first]);
    screen.dispose?.();
    await vi.waitFor(() =>
      expect(requests.some((request) => request.method === 'PUT' && request.path.endsWith('/saves/c%3A5'))).toBe(true),
    );
    const put = requests.find((request) => request.method === 'PUT' && request.path.endsWith('/saves/c%3A5'));
    expect(JSON.parse(put?.body ?? 'null')).toEqual({
      durationMs: expect.any(Number),
      replay: encodePandas([first]),
      memo: String(markCell),
    });
  });

  it('refuse une course de Pandas déjà à quatre joueurs', async () => {
    const host = document.createElement('div');
    mountPlay(host, context(vi.fn(), racers(4)), pandasClient, 'c:5');
    await settle();
    expect(host.querySelector('.pd-cell')).toBeNull();
    expect(host.textContent).toContain('Cette course est complète : 4 joueurs au plus.');
  });
});
