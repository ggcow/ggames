import { env, runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { PlayerInfo } from '../../src/shared/platform/protocol.ts';
import { PlatformStore } from '../../src/worker/platform/store.ts';
import type { World } from '../../src/worker/platform/world.ts';

const world = () => (env.WORLD as DurableObjectNamespace<World>).getByName('main');

let counter = 0;

/** Joueur de test, écrit directement dans la base appliquée par les migrations. */
const insertPlayer = (store: PlatformStore, name = 'Zoé'): PlayerInfo => {
  counter += 1;
  const player: PlayerInfo = { id: `eco${counter}`, name: `${name}${counter}`, created: 1, avatar: null };
  store.insertPlayer(player, `login${counter}`, 'hash');
  return player;
};

describe('store — soldes et victoires', () => {
  it('crée un compte à zéro et lit ses soldes', async () => {
    await runInDurableObject(world(), (_instance, state) => {
      const store = new PlatformStore(state.storage.sql);
      const player = insertPlayer(store);
      expect(store.balances(player.id)).toEqual({ coins: 0, diamonds: 0 });
      expect(store.findAccount(player.id)).toMatchObject({ coins: 0, diamonds: 0 });
    });
  });

  it('ajoute des pièces et des diamants à un solde non nul', async () => {
    await runInDurableObject(world(), (_instance, state) => {
      const store = new PlatformStore(state.storage.sql);
      const player = insertPlayer(store);
      store.addRewards(player.id, 10, 3);
      store.addRewards(player.id, 5, 2);
      expect(store.balances(player.id)).toEqual({ coins: 15, diamonds: 5 });
      expect(store.findAccount(player.id)).toMatchObject({ coins: 15, diamonds: 5 });
    });
  });

  it('détecte la première victoire du joueur sur la clé', async () => {
    await runInDurableObject(world(), (_instance, state) => {
      const store = new PlatformStore(state.storage.sql);
      const player = insertPlayer(store);
      expect(store.hasWon('fioles', player.id, 'c:1')).toBe(false);
      store.insertRun({
        id: `run${counter}`,
        game: 'fioles',
        key: 'c:1',
        player: player.id,
        status: 'lost',
        value: 0,
        durationMs: 1,
        replay: '',
        ended: 1,
      });
      expect(store.hasWon('fioles', player.id, 'c:1')).toBe(false);
      store.insertRun({
        id: `run${counter}w`,
        game: 'fioles',
        key: 'c:1',
        player: player.id,
        status: 'won',
        value: 3,
        durationMs: 1,
        replay: '',
        ended: 2,
      });
      expect(store.hasWon('fioles', player.id, 'c:1')).toBe(true);
      expect(store.hasWon('fioles', player.id, 'c:2')).toBe(false);
      expect(store.hasWonWithValue('fioles', player.id, 'c:1', 3)).toBe(true);
      expect(store.hasWonWithValue('fioles', player.id, 'c:1', 2)).toBe(false);
    });
  });
});
