import { afterEach, describe, expect, it, vi } from 'vitest';
import { fiolesClient } from '../../src/client/games/fioles/index.ts';
import { ApiClient } from '../../src/client/platform/api.ts';
import { ChatStore } from '../../src/client/platform/chat.ts';
import type { AppContext } from '../../src/client/platform/context.ts';
import { Installer } from '../../src/client/platform/install.ts';
import { LiveClient } from '../../src/client/platform/live.ts';
import { mountGame } from '../../src/client/platform/screens/game.ts';
import { createLocalStore } from '../../src/client/platform/storage.ts';
import { PLATFORM_STRINGS } from '../../src/client/platform/strings.ts';
import type { Account, GameState, Presence } from '../../src/shared/platform/protocol.ts';

const me: Account = { id: 'abc123', name: 'Léa', created: 1, login: 'lea', avatar: '🐶', coins: 0, diamonds: 0 };
const state: GameState = { players: [me], progress: [], records: {}, lockedUntil: {} };

/** Connexion temps réel simulée : le test décide quand la présence arrive. */
class FakeSocket extends EventTarget {
  readyState: number = WebSocket.CONNECTING;

  constructor() {
    super();
    sockets.push(this);
  }

  send(): void {}

  close(): void {
    this.readyState = WebSocket.CLOSED;
  }

  open(): void {
    this.readyState = WebSocket.OPEN;
    this.dispatchEvent(new Event('open'));
  }

  receive(data: unknown): void {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data) }));
  }
}

const sockets: FakeSocket[] = [];

/** Contexte réel, sans réseau : la page du jeu et le salon reçoivent leurs données par l'API simulée. */
function context(navigate: (route: unknown) => void, game = state): AppContext {
  const api = new ApiClient(
    vi.fn(async (input: string) => new Response(JSON.stringify(input === '/api/games/fioles' ? game : []))),
  );
  return {
    api,
    live: new LiveClient(() => new FakeSocket() as unknown as WebSocket, 'ws://test'),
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

describe('page d’un jeu', () => {
  it('ramène au menu depuis un bouton du bandeau, sans en-tête à lui seul', async () => {
    const navigate = vi.fn();
    const host = document.createElement('div');
    const screen = mountGame(host, context(navigate), fiolesClient);
    await vi.waitFor(() => expect(host.querySelector('.game-hero')).not.toBeNull());

    expect(host.querySelector('.topbar')).toBeNull();
    const hero = host.querySelector('.game-hero');
    const back = hero?.querySelector<HTMLButtonElement>('button.round');
    expect(back?.getAttribute('aria-label')).toBe(PLATFORM_STRINGS.fr.back);

    back?.click();
    expect(navigate).toHaveBeenCalledWith({ name: 'hub' });
    screen.dispose?.();
  });

  it('met les joueurs en ligne puis le classement des joueurs dans la barre latérale, la grille au centre', async () => {
    const host = document.createElement('div');
    const screen = mountGame(host, context(vi.fn()), fiolesClient);
    await vi.waitFor(() => expect(host.querySelector('.level')).not.toBeNull());
    const titles = (selector: string) =>
      [...host.querySelectorAll(`${selector} .section-title`)].map((title) => title.textContent);
    expect(titles('.side-bar')).toEqual([PLATFORM_STRINGS.fr.online, PLATFORM_STRINGS.fr.players]);
    expect(titles('.screen-content')).toEqual([PLATFORM_STRINGS.fr.levels]);
    expect(host.querySelector('.screen-content .level')).not.toBeNull();
    screen.dispose?.();
  });

  it('montre dans En ligne les joueurs des autres jeux, et les rejoint', async () => {
    const navigate = vi.fn();
    const ctx = context(navigate);
    ctx.live.connect('tok');
    const socket = sockets.at(-1);
    if (!socket) throw new Error('pas de connexion');
    socket.open();
    const friend: Presence = { player: 'other1', name: 'Tom', game: 'pandas', key: 'c:3', state: null, value: 0 };
    socket.receive({ type: 'presence', online: [friend] });

    const host = document.createElement('div');
    const screen = mountGame(host, ctx, fiolesClient);
    await vi.waitFor(() => expect(host.querySelector('.level')).not.toBeNull());
    const chip = host.querySelector<HTMLButtonElement>('.online-chip');
    expect(chip?.textContent).toContain('Tom');
    expect(chip?.classList.contains('joinable')).toBe(true);
    chip?.click();
    expect(navigate).toHaveBeenCalledWith({ name: 'play', game: 'pandas', key: 'c:3' });
    screen.dispose?.();
  });

  afterEach(() => vi.useRealTimers());

  it('compte les minutes d’un niveau bloqué, puis le rouvre de lui-même', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const blocked = { ...state, lockedUntil: { 'c:1': Date.now() + 60_000 + 500 } };
    const host = document.createElement('div');
    const screen = mountGame(host, context(vi.fn(), blocked), fiolesClient);
    await vi.waitFor(() => expect(host.querySelector('.level')).not.toBeNull());
    const first = () => host.querySelector<HTMLButtonElement>('.level');
    expect(first()?.classList.contains('cooling')).toBe(true);
    expect(first()?.textContent).toBe('⏳2 min');
    vi.advanceTimersByTime(500);
    expect(first()?.textContent).toBe('⏳1 min');
    vi.advanceTimersByTime(60_000);
    expect(first()?.classList.contains('open')).toBe(true);
    expect(first()?.disabled).toBe(false);
    screen.dispose?.();
  });
});
