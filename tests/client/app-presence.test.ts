import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/client/platform/app.ts';
import { clearCelebrations } from '../../src/client/platform/effects/overlay.ts';
import { Installer } from '../../src/client/platform/install.ts';
import { PLATFORM_STRINGS } from '../../src/client/platform/strings.ts';
import type { Account, Presence } from '../../src/shared/platform/protocol.ts';

const me: Account = { id: 'player1', name: 'Moi', created: 1, login: 'moi', avatar: '🐶', coins: 0, diamonds: 0 };

class FakeSocket extends EventTarget {
  static instances: FakeSocket[] = [];
  readyState: number = WebSocket.CONNECTING;
  readonly sent: string[] = [];

  constructor() {
    super();
    FakeSocket.instances.push(this);
  }

  send(data: string): void {
    this.sent.push(data);
  }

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

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

function storageWithSession(): Storage {
  const values = new Map<string, string>();
  const storage = {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => [...values.keys()][index] ?? null,
    removeItem: (key: string) => values.delete(key),
    setItem: (key: string, value: string) => values.set(key, value),
  };
  storage.setItem('ggames.session', JSON.stringify({ token: 'tok', player: me }));
  return storage as Storage;
}

const snapshot = (others: Presence[]) => ({ type: 'presence', online: others });

describe('accueil et présence', () => {
  beforeEach(() => {
    FakeSocket.instances = [];
    window.location.hash = '#/';
  });
  afterEach(() => {
    clearCelebrations();
    document.body.replaceChildren();
  });

  it('fait apparaître un joueur qui passe en ligne sans rouvrir ni recharger la page', async () => {
    const root = document.createElement('div');
    document.body.append(root);
    const fetchImpl = vi.fn(async (input: string, _init?: RequestInit) => {
      const path = new URL(input, 'https://test.local').pathname;
      if (path === '/api/games') return json([]);
      if (path === '/api/players') return json([]);
      if (path === '/api/me') return json(me);
      if (path === '/api/chat') return json([]);
      return json({});
    });
    const app = new App({
      root,
      storage: storageWithSession(),
      fetch: (input, init) => fetchImpl(input, init),
      createSocket: () => new FakeSocket() as unknown as WebSocket,
      socketBase: 'wss://test.local',
      languages: ['fr'],
      installer: new Installer({ userAgent: '', standalone: true }),
    });
    app.start();
    await vi.waitFor(() => expect(root.querySelector('.brand')).not.toBeNull());
    const socket = FakeSocket.instances[0];
    if (!socket) throw new Error('pas de connexion');
    socket.open();
    expect(root.textContent).toContain(PLATFORM_STRINGS.fr.nobodyOnline);

    const friend: Presence = { player: 'friend1', name: 'Ami', game: null, key: null, state: null, value: 0 };
    socket.receive(snapshot([friend]));

    expect(root.querySelector('.online-list')?.textContent).toContain('Ami');
    expect(root.textContent).not.toContain(PLATFORM_STRINGS.fr.nobodyOnline);
  });

  it('affiche un bandeau global quand un joueur gagne des diamants, sans toucher à l’écran', async () => {
    const root = document.createElement('div');
    document.body.append(root);
    const fetchImpl = vi.fn(async (input: string) => {
      const path = new URL(input, 'https://test.local').pathname;
      if (path === '/api/games') return json([]);
      if (path === '/api/players') return json([]);
      if (path === '/api/me') return json(me);
      if (path === '/api/chat') return json([]);
      return json({});
    });
    const app = new App({
      root,
      storage: storageWithSession(),
      fetch: (input) => fetchImpl(input),
      createSocket: () => new FakeSocket() as unknown as WebSocket,
      socketBase: 'wss://test.local',
      languages: ['fr'],
      installer: new Installer({ userAgent: '', standalone: true }),
    });
    app.start();
    await vi.waitFor(() => expect(root.querySelector('.brand')).not.toBeNull());
    const socket = FakeSocket.instances[0];
    if (!socket) throw new Error('pas de connexion');
    socket.open();

    socket.receive({
      type: 'celebrate',
      celebration: {
        player: 'friend1',
        name: 'Ami',
        game: 'pandas',
        key: 'c:1',
        reason: 'record',
        animation: 'base',
        at: Date.now(),
      },
    });

    const overlay = document.querySelector('.celebration');
    expect(overlay?.querySelector('.celebration-message')?.textContent).toBe(
      PLATFORM_STRINGS.fr.celebrateRecord('Ami'),
    );
    expect(overlay?.querySelector('.celebration-detail')?.textContent).toContain('Niveau');
    expect(root.querySelector('.brand')).not.toBeNull();
  });

  it('parle à la première personne pour sa propre victoire', async () => {
    const root = document.createElement('div');
    document.body.append(root);
    const app = new App({
      root,
      storage: storageWithSession(),
      fetch: async (input) => {
        const path = new URL(input, 'https://test.local').pathname;
        if (path === '/api/games' || path === '/api/players' || path === '/api/chat') return json([]);
        if (path === '/api/me') return json(me);
        return json({});
      },
      createSocket: () => new FakeSocket() as unknown as WebSocket,
      socketBase: 'wss://test.local',
      languages: ['fr'],
      installer: new Installer({ userAgent: '', standalone: true }),
    });
    app.start();
    await vi.waitFor(() => expect(root.querySelector('.brand')).not.toBeNull());
    FakeSocket.instances[0]?.open();
    FakeSocket.instances[0]?.receive({
      type: 'celebrate',
      celebration: {
        player: me.id,
        name: me.name,
        game: 'pandas',
        key: 'c:1',
        reason: 'perfect',
        animation: 'base',
        at: Date.now(),
      },
    });

    expect(document.querySelector('.celebration-message')?.textContent).toBe(PLATFORM_STRINGS.fr.celebratePerfectSelf);
  });
});
