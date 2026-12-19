import { env, runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { encodeActions as encodeBouquets } from '../../src/shared/games/bouquets/definition.ts';
import { campaignKey } from '../../src/shared/games/campaign.ts';
import { encodeThrows } from '../../src/shared/games/couteaux/definition.ts';
import { encodeActions, type FiolesAction } from '../../src/shared/games/fioles/definition.ts';
import { type Board, cloneBoard, pour } from '../../src/shared/games/fioles/rules.ts';
import { encodeActions as encodeNonogram } from '../../src/shared/games/nonogram/definition.ts';
import { encodeActions as encodePandas } from '../../src/shared/games/pandas/definition.ts';
import { encodeActions as encodeParking } from '../../src/shared/games/parking/definition.ts';
import { encodeActions as encodeTrace } from '../../src/shared/games/trace/definition.ts';
import type {
  GameState,
  GameSummary,
  PlayerGameDetail,
  Run,
  SavedRun,
  SubmitRunResponse,
} from '../../src/shared/platform/protocol.ts';
import { LIMITS } from '../../src/shared/platform/protocol.ts';
import type { World } from '../../src/worker/platform/world.ts';
import { bouquetsWin } from '../support/bouquets.ts';
import { couteauxLoss, couteauxWin, couteauxWinWithMiss } from '../support/couteaux.ts';
import { fiolesLevel, solve } from '../support/fioles-solver.ts';
import { nonogramWin } from '../support/nonogram.ts';
import { pandasWin, pandasWinReplay } from '../support/pandas.ts';
import { parkingWin } from '../support/parking.ts';
import { traceWin } from '../support/trace.ts';
import { call, newPlayer } from './support.ts';

const solution = (board: Board): FiolesAction[] => {
  const actions = solve(board);
  if (!actions) throw new Error('plateau sans solution');
  return actions;
};

const LEVEL_1 = fiolesLevel(1);
const WIN_1 = encodeActions(solution(LEVEL_1));

/** Victoire plus longue que WIN_1 : un détour, puis une solution depuis le plateau obtenu. */
const detour = (board: Board, moves: number): FiolesAction[] => {
  for (let from = 0; from < board.length; from++) {
    for (let to = 0; to < board.length; to++) {
      const after = cloneBoard(board);
      if (from === to || pour(after, from, to) === 0) continue;
      const rest = solve(after);
      if (rest && rest.length + 1 > moves) return [{ type: 'pour', from, to }, ...rest];
    }
  }
  throw new Error('pas de détour');
};
const LEVEL_2 = fiolesLevel(2);
const WIN_2 = encodeActions(solution(LEVEL_2));

const world = () => (env.WORLD as DurableObjectNamespace<World>).getByName('main');

const submit = (token: string, body: unknown) => call<SubmitRunResponse>('/api/games/fioles/runs', { token, body });

describe('jeux', () => {
  it('liste les jeux disponibles avec leurs statistiques', async () => {
    const { token } = await newPlayer();
    const { body } = await call<GameSummary[]>('/api/games', { token });
    expect(body).toEqual([
      { id: 'fioles', players: 0, runs: 0, lastPlayed: null },
      { id: 'bouquets', players: 0, runs: 0, lastPlayed: null },
      { id: 'pandas', players: 0, runs: 0, lastPlayed: null },
      { id: 'parking', players: 0, runs: 0, lastPlayed: null },
      { id: 'couteaux', players: 0, runs: 0, lastPlayed: null },
      { id: 'nonogram', players: 0, runs: 0, lastPlayed: null },
      { id: 'trace', players: 0, runs: 0, lastPlayed: null },
    ]);
  });

  it('répond 404 pour un jeu inconnu', async () => {
    const { token } = await newPlayer();
    expect((await call('/api/games/inconnu', { token })).status).toBe(404);
  });
});

describe('parties', () => {
  it('enregistre une partie gagnée avec le score recalculé par le serveur', async () => {
    const me = await newPlayer();
    const { status, body } = await submit(me.token, {
      key: campaignKey(1),
      status: 'won',
      durationMs: 12_000,
      replay: WIN_1,
    });
    expect(status).toBe(200);
    expect(body.run).toMatchObject({ key: 'c:1', status: 'won', value: WIN_1.length / 2, player: me.player.id });
    expect(body.records).toEqual([{ player: me.player.id, value: body.run.value, run: body.run.id }]);
  });

  it('refuse une victoire dont le replay ne résout pas le niveau', async () => {
    const { token } = await newPlayer();
    const partial = WIN_1.slice(0, 2);
    expect((await submit(token, { key: 'c:1', status: 'won', durationMs: 1, replay: partial })).status).toBe(400);
  });

  it('refuse un replay contenant une action impossible', async () => {
    const { token } = await newPlayer();
    expect((await submit(token, { key: 'c:1', status: 'abandoned', durationMs: 1, replay: 'u' })).status).toBe(400);
    expect((await submit(token, { key: 'c:1', status: 'abandoned', durationMs: 1, replay: 'zz' })).status).toBe(400);
  });

  it('refuse une clé inconnue', async () => {
    const { token } = await newPlayer();
    expect((await submit(token, { key: 'x:1', status: 'abandoned', durationMs: 1, replay: '' })).status).toBe(400);
    expect((await submit(token, { key: 'c:0', status: 'abandoned', durationMs: 1, replay: '' })).status).toBe(400);
  });

  it('refuse un niveau que personne n’a débloqué, puis l’accepte une fois le précédent gagné', async () => {
    const { token } = await newPlayer();
    const win2 = encodeActions(solution(fiolesLevel(2)));
    expect((await submit(token, { key: 'c:2', status: 'won', durationMs: 1, replay: win2 })).status).toBe(403);
    await submit(token, { key: 'c:1', status: 'abandoned', durationMs: 1, replay: WIN_1.slice(0, 2) });
    expect((await submit(token, { key: 'c:2', status: 'won', durationMs: 1, replay: win2 })).status).toBe(403);
    await submit(token, { key: 'c:1', status: 'won', durationMs: 1, replay: WIN_1 });
    expect((await submit(token, { key: 'c:2', status: 'won', durationMs: 1, replay: win2 })).status).toBe(200);
  });

  it('accepte un niveau débloqué par un autre joueur : on peut le rejoindre', async () => {
    const leader = await newPlayer();
    const joiner = await newPlayer();
    const win2 = encodeActions(solution(fiolesLevel(2)));
    await submit(leader.token, { key: 'c:1', status: 'won', durationMs: 1, replay: WIN_1 });
    expect((await submit(joiner.token, { key: 'c:2', status: 'won', durationMs: 1, replay: win2 })).status).toBe(200);
    const win3 = encodeActions(solution(fiolesLevel(3)));
    expect((await submit(joiner.token, { key: 'c:3', status: 'won', durationMs: 1, replay: win3 })).status).toBe(403);
  });

  it('calcule progression, détail par niveau et replay de ses propres parties', async () => {
    const me = await newPlayer();
    const other = await newPlayer();
    const abandoned = await submit(me.token, {
      key: 'c:1',
      status: 'abandoned',
      durationMs: 3000,
      replay: WIN_1.slice(0, 2),
    });
    const won = await submit(me.token, { key: 'c:1', status: 'won', durationMs: 9000, replay: WIN_1 });

    const state = await call<GameState>('/api/games/fioles', { token: other.token });
    expect(state.body.progress).toEqual([
      { player: me.player.id, completed: 1, runs: 2, playTimeMs: 12_000, lastPlayed: won.body.run.ended },
    ]);
    expect(state.body.records['c:1']?.[0]?.player).toBe(me.player.id);
    expect(state.body.players.map((p) => p.id)).toEqual(expect.arrayContaining([me.player.id, other.player.id]));

    const detail = await call<PlayerGameDetail>(`/api/games/fioles/players/${me.player.id}`, { token: me.token });
    expect(detail.body.keys).toEqual([
      {
        key: 'c:1',
        attempts: 2,
        firstWinAttempts: 2,
        firstWinDurationMs: 9000,
        best: won.body.run,
        rank: 1,
        replayVisible: true,
      },
    ]);

    expect((await call(`/api/runs/${abandoned.body.run.id}`, { token: me.token })).status).toBe(404);
    const run = await call<Run>(`/api/runs/${won.body.run.id}`, { token: me.token });
    expect(run.body).toEqual({ ...won.body.run, replay: WIN_1 });

    const games = await call<GameSummary[]>('/api/games', { token: other.token });
    expect(games.body[0]).toMatchObject({ id: 'fioles', players: 1, runs: 2 });
  });

  it('ne montre les replays d’un ami que pour les niveaux réussis par les deux', async () => {
    const me = await newPlayer();
    const friend = await newPlayer();
    const friendWin = await submit(friend.token, { key: 'c:1', status: 'won', durationMs: 1, replay: WIN_1 });

    // L'ami a réussi le niveau 1, pas moi : ni la ligne ni le replay ne sont visibles.
    const hidden = await call<PlayerGameDetail>(`/api/games/fioles/players/${friend.player.id}`, {
      token: me.token,
    });
    expect(hidden.body.keys).toEqual([]);
    expect((await call(`/api/runs/${friendWin.body.run.id}`, { token: me.token })).status).toBe(404);

    // Je réussis le niveau 1 : son replay devient consultable.
    await submit(me.token, { key: 'c:1', status: 'won', durationMs: 2, replay: WIN_1 });
    const shared = await call<PlayerGameDetail>(`/api/games/fioles/players/${friend.player.id}`, {
      token: me.token,
    });
    expect(shared.body.keys).toEqual([
      {
        key: 'c:1',
        attempts: 1,
        firstWinAttempts: 1,
        firstWinDurationMs: 1,
        best: friendWin.body.run,
        rank: 1,
        replayVisible: true,
      },
    ]);
    const run = await call<Run>(`/api/runs/${friendWin.body.run.id}`, { token: me.token });
    expect(run.body).toEqual({ ...friendWin.body.run, replay: WIN_1 });

    // Un niveau que l'ami a joué sans le gagner reste hors de sa liste, même si moi je l'ai réussi.
    await submit(friend.token, { key: 'c:2', status: 'lost', durationMs: 1, replay: WIN_2.slice(0, 2) });
    await submit(me.token, { key: 'c:2', status: 'won', durationMs: 1, replay: WIN_2 });
    const after = await call<PlayerGameDetail>(`/api/games/fioles/players/${friend.player.id}`, {
      token: me.token,
    });
    expect(after.body.keys.map((key) => key.key)).toEqual(['c:1']);
  });

  it('ne montre le replay d’un ami qu’après avoir fait aussi bien que lui', async () => {
    const me = await newPlayer();
    const friend = await newPlayer();
    const friendWin = await submit(friend.token, { key: 'c:1', status: 'won', durationMs: 1, replay: WIN_1 });
    const detail = () => call<PlayerGameDetail>(`/api/games/fioles/players/${friend.player.id}`, { token: me.token });
    const watch = () => call(`/api/runs/${friendWin.body.run.id}`, { token: me.token });

    // Moins bien que lui : la ligne apparaît, son replay reste verrouillé.
    await submit(me.token, {
      key: 'c:1',
      status: 'won',
      durationMs: 1,
      replay: encodeActions(detour(LEVEL_1, WIN_1.length / 2)),
    });
    expect((await detail()).body.keys).toEqual([
      {
        key: 'c:1',
        attempts: 1,
        firstWinAttempts: 1,
        firstWinDurationMs: 1,
        best: friendWin.body.run,
        rank: 1,
        replayVisible: false,
      },
    ]);
    expect((await watch()).status).toBe(404);

    // Aussi bien que lui : son replay s'ouvre, et le mien reste visible pour lui, qui a fait aussi bien.
    const myWin = await submit(me.token, { key: 'c:1', status: 'won', durationMs: 1, replay: WIN_1 });
    expect((await detail()).body.keys[0]?.replayVisible).toBe(true);
    expect((await watch()).status).toBe(200);
    expect((await call(`/api/runs/${myWin.body.run.id}`, { token: friend.token })).status).toBe(200);
  });

  it('ouvre le replay d’un ami moins bon que soi', async () => {
    const me = await newPlayer();
    const friend = await newPlayer();
    const slower = await submit(friend.token, {
      key: 'c:1',
      status: 'won',
      durationMs: 1,
      replay: encodeActions(detour(LEVEL_1, WIN_1.length / 2)),
    });
    await submit(me.token, { key: 'c:1', status: 'won', durationMs: 1, replay: WIN_1 });
    expect((await call(`/api/runs/${slower.body.run.id}`, { token: me.token })).status).toBe(200);
  });

  it('ne sert le replay que des parties gagnées', async () => {
    const me = await newPlayer();
    const lost = await submit(me.token, { key: 'c:1', status: 'lost', durationMs: 1000, replay: WIN_1.slice(0, 2) });
    expect(lost.status).toBe(200);
    expect((await call(`/api/runs/${lost.body.run.id}`, { token: me.token })).status).toBe(404);

    const abandoned = await submit(me.token, { key: 'c:1', status: 'abandoned', durationMs: 1, replay: '' });
    expect(abandoned.status).toBe(200);
    expect((await call(`/api/runs/${abandoned.body.run.id}`, { token: me.token })).status).toBe(404);

    expect((await call('/api/runs/inconnu', { token: me.token })).status).toBe(404);

    const won = await submit(me.token, { key: 'c:1', status: 'won', durationMs: 1, replay: WIN_1 });
    const replay = await call<Run>(`/api/runs/${won.body.run.id}`, { token: me.token });
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual({ ...won.body.run, replay: WIN_1 });
  });

  it('liste les niveaux de la fiche par numéro croissant, quel que soit l’ordre des parties', async () => {
    const me = await newPlayer();
    const friend = await newPlayer();
    await submit(me.token, { key: 'c:1', status: 'won', durationMs: 1, replay: WIN_1 });
    await submit(me.token, { key: 'c:2', status: 'won', durationMs: 1, replay: WIN_2 });
    await submit(friend.token, { key: 'c:1', status: 'won', durationMs: 1, replay: WIN_1 });
    await submit(friend.token, { key: 'c:2', status: 'won', durationMs: 1, replay: WIN_2 });
    await submit(me.token, { key: 'c:1', status: 'lost', durationMs: 1, replay: WIN_1.slice(0, 2) });
    const keys = async (token: string, player: string) =>
      (await call<PlayerGameDetail>(`/api/games/fioles/players/${player}`, { token })).body.keys.map((k) => k.key);
    expect(await keys(me.token, me.player.id)).toEqual(['c:1', 'c:2']);
    expect(await keys(me.token, friend.player.id)).toEqual(['c:1', 'c:2']);
    expect(await keys(friend.token, me.player.id)).toEqual(['c:1', 'c:2']);
  });

  it('ne propose pas de replay pour un niveau sans victoire', async () => {
    const me = await newPlayer();
    const lost = await submit(me.token, { key: 'c:1', status: 'lost', durationMs: 1, replay: WIN_1.slice(0, 2) });
    expect(lost.status).toBe(200);

    const detail = await call<PlayerGameDetail>(`/api/games/fioles/players/${me.player.id}`, { token: me.token });
    expect(detail.body.keys).toEqual([
      {
        key: 'c:1',
        attempts: 1,
        firstWinAttempts: null,
        firstWinDurationMs: null,
        best: null,
        rank: null,
        replayVisible: true,
      },
    ]);
  });

  it('classe les joueurs par meilleur score et ne garde que le meilleur de chacun', async () => {
    const a = await newPlayer();
    const b = await newPlayer();
    const slower = encodeActions(detour(LEVEL_1, WIN_1.length / 2));
    await submit(a.token, { key: 'c:1', status: 'won', durationMs: 1, replay: slower });
    await submit(b.token, { key: 'c:1', status: 'won', durationMs: 1, replay: WIN_1 });
    const best = await submit(a.token, { key: 'c:1', status: 'won', durationMs: 1, replay: WIN_1 });
    expect(best.body.records.map((r) => r.player)).toEqual([b.player.id, a.player.id]);
    expect(best.body.records.every((r) => r.value === WIN_1.length / 2)).toBe(true);
  });

  it('donne les essais et le temps de la première victoire, puis le rang ex æquo du meilleur score', async () => {
    const a = await newPlayer();
    const b = await newPlayer();
    const c = await newPlayer();
    const slower = encodeActions(detour(LEVEL_1, WIN_1.length / 2));

    await submit(a.token, { key: 'c:1', status: 'lost', durationMs: 500, replay: WIN_1.slice(0, 2) });
    await submit(a.token, { key: 'c:1', status: 'won', durationMs: 4000, replay: slower });
    await submit(a.token, { key: 'c:1', status: 'won', durationMs: 2000, replay: WIN_1 });
    await submit(b.token, { key: 'c:1', status: 'won', durationMs: 1000, replay: WIN_1 });
    await submit(c.token, { key: 'c:1', status: 'won', durationMs: 1000, replay: slower });

    const detailOf = async (token: string, player: string) =>
      (await call<PlayerGameDetail>(`/api/games/fioles/players/${player}`, { token })).body.keys[0];

    // La première victoire est la plus lente et arrive au deuxième essai ; son meilleur score est le 9 ex æquo.
    expect(await detailOf(a.token, a.player.id)).toMatchObject({
      attempts: 3,
      firstWinAttempts: 2,
      firstWinDurationMs: 4000,
      rank: 1,
    });
    expect((await detailOf(b.token, b.player.id))?.rank).toBe(1);
    expect((await detailOf(c.token, c.player.id))?.rank).toBe(2);
  });
});

describe('parties en cours', () => {
  const path = '/api/games/fioles/saves/c%3A1';
  const save = (token: string, durationMs: number, replay: string, memo = '') =>
    call<SavedRun>(path, { method: 'PUT', token, body: { durationMs, replay, memo } });

  it('conserve le replay et les données propres au client d’une partie en cours, puis les efface', async () => {
    const me = await newPlayer();
    const partial = WIN_1.slice(0, 2);
    expect((await call<SavedRun | null>(path, { token: me.token })).body).toBeNull();

    const saved = await save(me.token, 12_000, partial, '6.12');
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual({ durationMs: 12_000, replay: partial, memo: '6.12' });
    expect((await call<SavedRun | null>(path, { token: me.token })).body).toEqual({
      durationMs: 12_000,
      replay: partial,
      memo: '6.12',
    });

    // Des croix seules, sans tentative, suffisent à conserver la partie en cours.
    expect((await save(me.token, 1_000, '', '6')).status).toBe(200);
    expect((await call<SavedRun | null>(path, { token: me.token })).body).toEqual({
      durationMs: 1_000,
      replay: '',
      memo: '6',
    });

    // Un replay et des données vides effacent la partie conservée.
    expect((await save(me.token, 0, '')).status).toBe(200);
    expect((await call<SavedRun | null>(path, { token: me.token })).body).toBeNull();

    await save(me.token, 1, partial);
    expect((await call(path, { method: 'DELETE', token: me.token })).status).toBe(200);
    expect((await call<SavedRun | null>(path, { token: me.token })).body).toBeNull();
  });

  it('refuse une partie déjà gagnée, une clé inconnue ou un niveau verrouillé', async () => {
    const me = await newPlayer();
    expect((await save(me.token, 1, WIN_1)).status).toBe(400);
    expect((await save(me.token, 1, 'zz')).status).toBe(400);
    expect((await save(me.token, 1, WIN_1.slice(0, 2), 'x'.repeat(LIMITS.memo + 1))).status).toBe(400);
    expect(
      (
        await call('/api/games/fioles/saves/c%3A0', {
          method: 'PUT',
          token: me.token,
          body: { durationMs: 1, replay: '' },
        })
      ).status,
    ).toBe(400);
    expect((await save(me.token, 1, '')).status).toBe(200);
    const locked = await call<SavedRun>(`/api/games/fioles/saves/c%3A2`, {
      method: 'PUT',
      token: me.token,
      body: { durationMs: 1, replay: '' },
    });
    expect(locked.status).toBe(403);
  });

  it('oublie la partie en cours quand la partie finit', async () => {
    const me = await newPlayer();
    await save(me.token, 5000, WIN_1.slice(0, 2));
    expect((await submit(me.token, { key: 'c:1', status: 'won', durationMs: 9000, replay: WIN_1 })).status).toBe(200);
    expect((await call<SavedRun | null>(path, { token: me.token })).body).toBeNull();
  });
});

describe('Bouquets', () => {
  const submitBouquets = (token: string, body: unknown) =>
    call<SubmitRunResponse>('/api/games/bouquets/runs', { token, body });
  const win = bouquetsWin(1);
  const replay = encodeBouquets(win);

  it('enregistre une partie gagnée avec le nombre de coups recalculé par le serveur', async () => {
    const me = await newPlayer();
    const { status, body } = await submitBouquets(me.token, { key: 'c:1', status: 'won', durationMs: 5000, replay });
    expect(status).toBe(200);
    expect(body.run).toMatchObject({ key: 'c:1', status: 'won', value: win.length, player: me.player.id });
    const games = await call<GameSummary[]>('/api/games', { token: me.token });
    expect(games.body.find((game) => game.id === 'bouquets')).toMatchObject({ players: 1, runs: 1 });
  });

  it('refuse une victoire incomplète ou un replay impossible', async () => {
    const { token } = await newPlayer();
    const partial = encodeBouquets(win.slice(0, 1));
    expect((await submitBouquets(token, { key: 'c:1', status: 'won', durationMs: 1, replay: partial })).status).toBe(
      400,
    );
    expect((await submitBouquets(token, { key: 'c:1', status: 'abandoned', durationMs: 1, replay: 'u' })).status).toBe(
      400,
    );
  });

  it('refuse un niveau hors de la campagne ou pas encore débloqué', async () => {
    const { token } = await newPlayer();
    expect((await submitBouquets(token, { key: 'c:101', status: 'abandoned', durationMs: 1, replay: '' })).status).toBe(
      400,
    );
    const win2 = encodeBouquets(bouquetsWin(2));
    expect((await submitBouquets(token, { key: 'c:2', status: 'won', durationMs: 1, replay: win2 })).status).toBe(403);
  });
});

describe('Pandas', () => {
  const submitPandas = (token: string, body: unknown) =>
    call<SubmitRunResponse>('/api/games/pandas/runs', { token, body });
  const win = pandasWin(1);
  const replay = encodePandas(win);

  it('enregistre une partie gagnée avec le nombre d’erreurs recalculé par le serveur', async () => {
    const me = await newPlayer();
    const { status, body } = await submitPandas(me.token, { key: 'c:1', status: 'won', durationMs: 5000, replay });
    expect(status).toBe(200);
    expect(body.run).toMatchObject({ key: 'c:1', status: 'won', value: 0, player: me.player.id });
    const games = await call<GameSummary[]>('/api/games', { token: me.token });
    expect(games.body.find((game) => game.id === 'pandas')).toMatchObject({ players: 1, runs: 1 });
  });

  it('accepte une victoire sur une grille 11 × 11 dont les cases dépassent 99', async () => {
    const friend = await newPlayer();
    // Un joueur a gagné les 120 premiers niveaux : la dernière page est ouverte pour tout le monde.
    await runInDurableObject(world(), (_instance, state) => {
      for (let level = 1; level <= 120; level++) {
        state.storage.sql.exec(
          `INSERT INTO runs (id, game, key, player, status, value, duration_ms, replay, ended)
           VALUES (?, 'pandas', ?, ?, 'won', 0, 1, '', ?)`,
          `unlock${level}`,
          `c:${level}`,
          friend.player.id,
          Date.now(),
        );
      }
    });
    const me = await newPlayer();
    const { status, body } = await submitPandas(me.token, {
      key: 'c:121',
      status: 'won',
      durationMs: 1,
      replay: pandasWinReplay(121),
    });
    expect(status).toBe(200);
    expect(body.run).toMatchObject({ key: 'c:121', status: 'won', value: 0, player: me.player.id });
  });

  it('enregistre une partie perdue à la première erreur, et refuse de la compter gagnée', async () => {
    const { token } = await newPlayer();
    // Case 0 : hors de la solution du niveau 1.
    const lost = encodePandas([win[0] ?? 0, 0]);
    expect((await submitPandas(token, { key: 'c:1', status: 'won', durationMs: 1, replay: lost })).status).toBe(400);
    const { status, body } = await submitPandas(token, { key: 'c:1', status: 'lost', durationMs: 1, replay: lost });
    expect(status).toBe(200);
    expect(body.run).toMatchObject({ status: 'lost', value: 1 });
  });

  it('refuse une victoire incomplète, obtenue malgré une erreur ou au replay impossible', async () => {
    const { token } = await newPlayer();
    const partial = encodePandas(win.slice(0, 2));
    expect((await submitPandas(token, { key: 'c:1', status: 'won', durationMs: 1, replay: partial })).status).toBe(400);
    const afterMiss = encodePandas([0, ...win]);
    expect((await submitPandas(token, { key: 'c:1', status: 'won', durationMs: 1, replay: afterMiss })).status).toBe(
      400,
    );
    expect((await submitPandas(token, { key: 'c:1', status: 'abandoned', durationMs: 1, replay: 'u' })).status).toBe(
      400,
    );
    expect((await submitPandas(token, { key: 'c:1', status: 'abandoned', durationMs: 1, replay: '99' })).status).toBe(
      400,
    );
  });

  it('ouvre les trois premiers niveaux pas encore gagnés, pas au-delà ni hors de la campagne', async () => {
    const { token } = await newPlayer();
    const win = (level: number) =>
      submitPandas(token, { key: `c:${level}`, status: 'won', durationMs: 1, replay: pandasWinReplay(level) });
    expect((await submitPandas(token, { key: 'c:161', status: 'abandoned', durationMs: 1, replay: '' })).status).toBe(
      400,
    );
    // Le niveau 101 existe, mais reste verrouillé tant que les précédents ne sont pas gagnés.
    expect((await submitPandas(token, { key: 'c:101', status: 'abandoned', durationMs: 1, replay: '' })).status).toBe(
      403,
    );
    expect((await win(4)).status).toBe(403);
    expect((await win(3)).status).toBe(200);
    // Le niveau 3 gagné, les trois premiers à gagner sont 1, 2 et 4.
    expect((await win(4)).status).toBe(200);
    expect((await win(6)).status).toBe(403);
    expect((await win(5)).status).toBe(200);
    // Un niveau déjà gagné se rejoue ; 3, 4 et 5 gagnés, les trois premiers à gagner sont 1, 2 et 6.
    expect((await win(3)).status).toBe(200);
    expect((await win(7)).status).toBe(403);
    expect((await win(6)).status).toBe(200);
  });

  it('bloque trente minutes, pour le seul perdant, le niveau perdu, sans bloquer les suivants', async () => {
    const me = await newPlayer();
    const friend = await newPlayer();
    const lost = await submitPandas(me.token, { key: 'c:1', status: 'lost', durationMs: 1, replay: '00' });
    const ended = lost.body.run.ended;

    const again = await submitPandas(me.token, { key: 'c:1', status: 'won', durationMs: 1, replay });
    expect(again.status).toBe(403);
    expect(again.body).toEqual({ error: 'cooldown' });
    const state = await call<GameState>('/api/games/pandas', { token: me.token });
    expect(state.body.lockedUntil).toEqual({ 'c:1': ended + 30 * 60 * 1000 });
    const win2 = pandasWinReplay(2);
    expect((await submitPandas(me.token, { key: 'c:2', status: 'won', durationMs: 1, replay: win2 })).status).toBe(200);

    const theirs = await call<GameState>('/api/games/pandas', { token: friend.token });
    expect(theirs.body.lockedUntil).toEqual({});
    expect((await submitPandas(friend.token, { key: 'c:1', status: 'won', durationMs: 1, replay })).status).toBe(200);
  });

  it('refuse une partie commencée pendant le blocage, et rouvre le niveau ensuite', async () => {
    const me = await newPlayer();
    const lost = await submitPandas(me.token, { key: 'c:1', status: 'lost', durationMs: 1, replay: '00' });
    // La défaite remonte à 29 minutes : une partie de deux minutes a commencé pendant le blocage.
    await runInDurableObject(world(), (_instance, state) => {
      state.storage.sql.exec('UPDATE runs SET ended = ? WHERE id = ?', Date.now() - 29 * 60 * 1000, lost.body.run.id);
    });
    const long = await submitPandas(me.token, { key: 'c:1', status: 'won', durationMs: 2 * 60 * 1000, replay });
    expect(long.status).toBe(403);
    await runInDurableObject(world(), (_instance, state) => {
      state.storage.sql.exec('UPDATE runs SET ended = ? WHERE id = ?', Date.now() - 31 * 60 * 1000, lost.body.run.id);
    });
    const state = await call<GameState>('/api/games/pandas', { token: me.token });
    expect(state.body.lockedUntil).toEqual({});
    expect((await submitPandas(me.token, { key: 'c:1', status: 'won', durationMs: 1000, replay })).status).toBe(200);
  });

  it('ne bloque rien dans un jeu sans blocage après une défaite', async () => {
    const { token } = await newPlayer();
    await submit(token, { key: 'c:1', status: 'lost', durationMs: 1, replay: WIN_1.slice(0, 2) });
    const state = await call<GameState>('/api/games/fioles', { token });
    expect(state.body.lockedUntil).toEqual({});
    expect((await submit(token, { key: 'c:1', status: 'won', durationMs: 1, replay: WIN_1 })).status).toBe(200);
  });
});

describe('Nonogram', () => {
  const submitNonogram = (token: string, body: unknown) =>
    call<SubmitRunResponse>('/api/games/nonogram/runs', { token, body });

  it('enregistre une victoire avec le nombre de touchers recalculé par le serveur', async () => {
    const me = await newPlayer();
    const actions = nonogramWin(1);
    const first = actions[0];
    if (!first) throw new Error('toucher attendu');
    // Un toucher annulé quitte le chemin final, sans poids dans le score (le jeu n'en a pas).
    const withUndo = encodeNonogram([first, { type: 'undo' }, ...actions]);
    const { status, body } = await submitNonogram(me.token, {
      key: 'c:1',
      status: 'won',
      durationMs: 5000,
      replay: withUndo,
    });
    expect(status).toBe(200);
    expect(body.run).toMatchObject({ key: 'c:1', status: 'won', value: 0, player: me.player.id });
    const games = await call<GameSummary[]>('/api/games', { token: me.token });
    expect(games.body.find((game) => game.id === 'nonogram')).toMatchObject({ players: 1, runs: 1 });
  });

  it('refuse une victoire incomplète ou un replay impossible', async () => {
    const { token } = await newPlayer();
    const actions = nonogramWin(1);
    expect(
      (
        await submitNonogram(token, {
          key: 'c:1',
          status: 'won',
          durationMs: 1,
          replay: encodeNonogram(actions.slice(0, 1)),
        })
      ).status,
    ).toBe(400);
    expect((await submitNonogram(token, { key: 'c:1', status: 'abandoned', durationMs: 1, replay: 'u' })).status).toBe(
      400,
    );
    expect(
      (await submitNonogram(token, { key: 'c:1', status: 'abandoned', durationMs: 1, replay: '999' })).status,
    ).toBe(400);
    expect((await submitNonogram(token, { key: 'c:1', status: 'abandoned', durationMs: 1, replay: 'a' })).status).toBe(
      400,
    );
  });

  it('refuse un niveau hors de la campagne ou pas encore débloqué', async () => {
    const { token } = await newPlayer();
    expect((await submitNonogram(token, { key: 'c:121', status: 'abandoned', durationMs: 1, replay: '' })).status).toBe(
      400,
    );
    expect(
      (
        await submitNonogram(token, {
          key: 'c:2',
          status: 'won',
          durationMs: 1,
          replay: encodeNonogram(nonogramWin(2)),
        })
      ).status,
    ).toBe(403);
  });
});

describe('Tracé', () => {
  const submitTrace = (token: string, body: unknown) =>
    call<SubmitRunResponse>('/api/games/trace/runs', { token, body });

  it('enregistre une victoire avec le nombre de directions recalculé par le serveur', async () => {
    const me = await newPlayer();
    const actions = traceWin(1);
    const first = actions[0];
    if (!first) throw new Error('direction attendue');
    const withUndo = encodeTrace([first, { type: 'undo' }, ...actions]);
    const { status, body } = await submitTrace(me.token, {
      key: 'c:1',
      status: 'won',
      durationMs: 5000,
      replay: withUndo,
    });
    expect(status).toBe(200);
    expect(body.run).toMatchObject({ key: 'c:1', status: 'won', value: actions.length, player: me.player.id });
    const games = await call<GameSummary[]>('/api/games', { token: me.token });
    expect(games.body.find((game) => game.id === 'trace')).toMatchObject({ players: 1, runs: 1 });
  });

  it('refuse une victoire incomplète ou un replay impossible', async () => {
    const { token } = await newPlayer();
    const actions = traceWin(1);
    expect(
      (
        await submitTrace(token, {
          key: 'c:1',
          status: 'won',
          durationMs: 1,
          replay: encodeTrace(actions.slice(0, -1)),
        })
      ).status,
    ).toBe(400);
    expect((await submitTrace(token, { key: 'c:1', status: 'abandoned', durationMs: 1, replay: 'u' })).status).toBe(
      400,
    );
    const first = actions[0];
    if (first?.type !== 'move') throw new Error('direction attendue');
    const opposite = { up: 'down', down: 'up', left: 'right', right: 'left' } as const;
    const blocked = encodeTrace([first, { type: 'move', direction: opposite[first.direction] }]);
    expect((await submitTrace(token, { key: 'c:1', status: 'abandoned', durationMs: 1, replay: blocked })).status).toBe(
      400,
    );
    expect((await submitTrace(token, { key: 'c:1', status: 'abandoned', durationMs: 1, replay: 'x' })).status).toBe(
      400,
    );
  });

  it('refuse un niveau hors de la campagne ou pas encore débloqué', async () => {
    const { token } = await newPlayer();
    expect((await submitTrace(token, { key: 'c:101', status: 'abandoned', durationMs: 1, replay: '' })).status).toBe(
      400,
    );
    expect(
      (
        await submitTrace(token, {
          key: 'c:2',
          status: 'won',
          durationMs: 1,
          replay: encodeTrace(traceWin(2)),
        })
      ).status,
    ).toBe(403);
  });
});

describe('Parking', () => {
  const submitParking = (token: string, body: unknown) =>
    call<SubmitRunResponse>('/api/games/parking/runs', { token, body });
  const win = parkingWin(1);

  it('enregistre une partie gagnée avec le nombre de coups recalculé par le serveur', async () => {
    const me = await newPlayer();
    const [first] = win;
    if (!first) throw new Error('coup attendu');
    const withUndo = encodeParking([first, { type: 'undo' }, ...win]);
    const { status, body } = await submitParking(me.token, {
      key: 'c:1',
      status: 'won',
      durationMs: 5000,
      replay: withUndo,
    });
    expect(status).toBe(200);
    expect(body.run).toMatchObject({ key: 'c:1', status: 'won', value: win.length, player: me.player.id });
    const games = await call<GameSummary[]>('/api/games', { token: me.token });
    expect(games.body.find((game) => game.id === 'parking')).toMatchObject({ players: 1, runs: 1 });
  });

  it('refuse une victoire incomplète ou un replay impossible', async () => {
    const { token } = await newPlayer();
    const partial = encodeParking(win.slice(0, 1));
    expect((await submitParking(token, { key: 'c:1', status: 'won', durationMs: 1, replay: partial })).status).toBe(
      400,
    );
    expect((await submitParking(token, { key: 'c:1', status: 'abandoned', durationMs: 1, replay: 'u' })).status).toBe(
      400,
    );
    expect((await submitParking(token, { key: 'c:1', status: 'abandoned', durationMs: 1, replay: 'a-4' })).status).toBe(
      400,
    );
  });

  it('refuse un niveau hors de la campagne ou pas encore débloqué', async () => {
    const { token } = await newPlayer();
    expect((await submitParking(token, { key: 'c:101', status: 'abandoned', durationMs: 1, replay: '' })).status).toBe(
      400,
    );
    const win2 = encodeParking(parkingWin(2));
    expect((await submitParking(token, { key: 'c:2', status: 'won', durationMs: 1, replay: win2 })).status).toBe(403);
  });
});

describe('Couteaux', () => {
  const submitCouteaux = (token: string, body: unknown) =>
    call<SubmitRunResponse>('/api/games/couteaux/runs', { token, body });

  it('enregistre une victoire avec le nombre de rebonds recalculé par le serveur', async () => {
    const me = await newPlayer();
    const replay = encodeThrows(couteauxWinWithMiss(1));
    const { status, body } = await submitCouteaux(me.token, { key: 'c:1', status: 'won', durationMs: 5000, replay });
    expect(status).toBe(200);
    expect(body.run).toMatchObject({ key: 'c:1', status: 'won', value: 1, player: me.player.id });
    const games = await call<GameSummary[]>('/api/games', { token: me.token });
    expect(games.body.find((game) => game.id === 'couteaux')).toMatchObject({ players: 1, runs: 1 });
  });

  it('enregistre une partie perdue au troisième rebond, et refuse de la compter gagnée', async () => {
    const { token } = await newPlayer();
    const lost = encodeThrows(couteauxLoss(1));
    expect((await submitCouteaux(token, { key: 'c:1', status: 'won', durationMs: 1, replay: lost })).status).toBe(400);
    const { status, body } = await submitCouteaux(token, { key: 'c:1', status: 'lost', durationMs: 1, replay: lost });
    expect(status).toBe(200);
    expect(body.run).toMatchObject({ status: 'lost', value: 3 });
  });

  it('refuse une victoire incomplète ou un replay impossible', async () => {
    const { token } = await newPlayer();
    const partial = encodeThrows(couteauxWin(1).slice(0, 2));
    expect((await submitCouteaux(token, { key: 'c:1', status: 'won', durationMs: 1, replay: partial })).status).toBe(
      400,
    );
    // Deux lancers au même pas : le second part avant que le premier arrive.
    expect(
      (await submitCouteaux(token, { key: 'c:1', status: 'abandoned', durationMs: 1, replay: '5.0' })).status,
    ).toBe(400);
  });

  it('refuse un niveau hors de la campagne ou pas encore débloqué', async () => {
    const { token } = await newPlayer();
    expect((await submitCouteaux(token, { key: 'c:101', status: 'abandoned', durationMs: 1, replay: '' })).status).toBe(
      400,
    );
    const win2 = encodeThrows(couteauxWin(2));
    expect((await submitCouteaux(token, { key: 'c:2', status: 'won', durationMs: 1, replay: win2 })).status).toBe(403);
  });
});
