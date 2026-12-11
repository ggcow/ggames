import { exports } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { campaignKey } from '../../src/shared/games/campaign.ts';
import { encodeActions, type FiolesAction } from '../../src/shared/games/fioles/definition.ts';
import { type Board, cloneBoard, pour } from '../../src/shared/games/fioles/rules.ts';
import type { CelebrationNotice, SubmitRunResponse } from '../../src/shared/platform/protocol.ts';
import { parseServerMessage } from '../../src/shared/platform/protocol.ts';
import { fiolesLevel, solve } from '../support/fioles-solver.ts';
import { call, newPlayer } from './support.ts';

const solution = (board: Board): FiolesAction[] => {
  const actions = solve(board);
  if (!actions) throw new Error('plateau sans solution');
  return actions;
};

const LEVEL_1 = fiolesLevel(1);
const OPTIMAL_1 = solution(LEVEL_1);
const WIN_1 = encodeActions(OPTIMAL_1);
const WIN_2 = encodeActions(solution(fiolesLevel(2)));

/** Victoire volontairement plus longue que l'optimum : jamais un score parfait. */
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
const LONG_1 = encodeActions(detour(LEVEL_1, OPTIMAL_1.length));

const submit = (token: string, key: string, status: 'won' | 'lost', replay: string) =>
  call<SubmitRunResponse>('/api/games/fioles/runs', {
    token,
    body: { key, status, durationMs: 1000, replay },
  });

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Ouvre une connexion temps réel et collecte les célébrations reçues. */
async function connect(token: string) {
  const response = await exports.default.fetch(
    new Request(`https://test.local/api/live?token=${token}`, { headers: { Upgrade: 'websocket' } }),
  );
  const ws = response.webSocket;
  if (!ws) throw new Error(`pas de websocket (statut ${response.status})`);
  ws.accept();
  const celebrations: CelebrationNotice[] = [];
  const waiters: (() => void)[] = [];
  ws.addEventListener('message', (event) => {
    const msg = typeof event.data === 'string' ? parseServerMessage(event.data) : null;
    if (msg?.type === 'celebrate') celebrations.push(msg.celebration);
    for (const resolve of waiters.splice(0)) resolve();
  });
  /** Attend une célébration vérifiant `predicate`. */
  async function celebrateUntil(predicate: (notice: CelebrationNotice) => boolean): Promise<CelebrationNotice> {
    for (;;) {
      const found = celebrations.find(predicate);
      if (found) return found;
      await new Promise<void>((resolve) => waiters.push(resolve));
    }
  }
  return { celebrations, celebrateUntil };
}

describe('récompenses', () => {
  it('donne des pièces à la première victoire et un diamant au score parfait', async () => {
    const me = await newPlayer();
    const first = await submit(me.token, campaignKey(1), 'won', WIN_1);
    expect(first.body.reward).toEqual({ coins: 10, diamonds: 1, reasons: ['perfect'] });
    expect(first.body.balances).toEqual({ coins: 10, diamonds: 1 });
    expect(first.body.celebration).toMatchObject({ game: 'fioles', key: campaignKey(1), reason: 'perfect' });
  });

  it('ne redonne pas le diamant d’un score parfait déjà obtenu sur le niveau', async () => {
    const me = await newPlayer();
    await submit(me.token, campaignKey(1), 'won', WIN_1);
    const again = await submit(me.token, campaignKey(1), 'won', WIN_1);
    expect(again.body.reward).toEqual({ coins: 0, diamonds: 0, reasons: [] });
    expect(again.body.balances).toEqual({ coins: 10, diamonds: 1 });
  });

  it('donne le diamant au premier score parfait d’un niveau déjà gagné sans score parfait', async () => {
    const me = await newPlayer();
    const first = await submit(me.token, campaignKey(1), 'won', LONG_1);
    expect(first.body.reward).toEqual({ coins: 10, diamonds: 0, reasons: [] });
    const perfect = await submit(me.token, campaignKey(1), 'won', WIN_1);
    expect(perfect.body.reward).toEqual({ coins: 0, diamonds: 1, reasons: ['perfect'] });
    const again = await submit(me.token, campaignKey(1), 'won', WIN_1);
    expect(again.body.reward).toEqual({ coins: 0, diamonds: 0, reasons: [] });
    expect(again.body.balances).toEqual({ coins: 10, diamonds: 1 });
  });

  it('ne redonne rien à une victoire déjà acquise sans score parfait', async () => {
    const me = await newPlayer();
    const first = await submit(me.token, campaignKey(1), 'won', LONG_1);
    expect(first.body.reward).toEqual({ coins: 10, diamonds: 0, reasons: [] });
    const again = await submit(me.token, campaignKey(1), 'won', LONG_1);
    expect(again.body.reward).toEqual({ coins: 0, diamonds: 0, reasons: [] });
    expect(again.body.balances).toEqual({ coins: 10, diamonds: 0 });
  });

  it('ne donne aucun diamant pour un record battu sans score parfait', async () => {
    const slow = await newPlayer();
    await submit(slow.token, campaignKey(1), 'won', LONG_1);

    const fast = await newPlayer();
    const better = await submit(fast.token, campaignKey(1), 'won', WIN_1);
    expect(better.body.reward).toEqual({ coins: 10, diamonds: 1, reasons: ['perfect'] });
  });

  it('ne récompense pas une défaite', async () => {
    const me = await newPlayer();
    const lost = await submit(me.token, campaignKey(1), 'lost', WIN_1.slice(0, 2));
    expect(lost.status).toBe(200);
    expect(lost.body.reward).toEqual({ coins: 0, diamonds: 0, reasons: [] });
    expect(lost.body.balances).toEqual({ coins: 0, diamonds: 0 });
  });
});

describe('célébrations', () => {
  it('diffuse un gain de diamants à tous les joueurs connectés', async () => {
    const observer = await newPlayer('observateur');
    const live = await connect(observer.token);
    const me = await newPlayer();
    await submit(me.token, campaignKey(1), 'won', WIN_1);
    const notice = await live.celebrateUntil((n) => n.player === me.player.id);
    expect(notice).toMatchObject({
      player: me.player.id,
      name: me.player.name,
      game: 'fioles',
      key: campaignKey(1),
      reason: 'perfect',
    });
  });

  it('ne diffuse qu’une fois par joueur pendant le délai de célébration', async () => {
    const observer = await newPlayer('observateur');
    const live = await connect(observer.token);
    const me = await newPlayer();
    await submit(me.token, campaignKey(1), 'won', WIN_1);
    const second = await submit(me.token, campaignKey(2), 'won', WIN_2);
    await live.celebrateUntil((n) => n.player === me.player.id);
    await delay(100);
    expect(live.celebrations.filter((n) => n.player === me.player.id)).toHaveLength(1);
    // La diffusion est retenue, mais le gagnant reçoit quand même sa célébration dans la réponse.
    expect(second.body.celebration).not.toBeNull();
  });

  it('ne diffuse rien pour une défaite', async () => {
    const live = await connect((await newPlayer('observateur')).token);
    const me = await newPlayer();
    await submit(me.token, campaignKey(1), 'lost', WIN_1.slice(0, 2));
    await delay(100);
    expect(live.celebrations).toEqual([]);
  });
});
