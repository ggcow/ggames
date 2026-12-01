import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveClient } from '../../src/client/platform/live.ts';
import { PING, PONG } from '../../src/shared/platform/protocol.ts';

/** WebSocket factice pilotable depuis le test. */
class FakeSocket extends EventTarget {
  static instances: FakeSocket[] = [];
  readyState: number = WebSocket.CONNECTING;
  readonly sent: string[] = [];
  readonly url: string;

  constructor(url: string) {
    super();
    this.url = url;
    FakeSocket.instances.push(this);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.readyState = WebSocket.CLOSED;
    this.dispatchEvent(new Event('close'));
  }

  open(): void {
    this.readyState = WebSocket.OPEN;
    this.dispatchEvent(new Event('open'));
  }

  receive(data: unknown): void {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data) }));
  }

  receiveRaw(data: string): void {
    this.dispatchEvent(new MessageEvent('message', { data }));
  }
}

const latest = () => FakeSocket.instances[FakeSocket.instances.length - 1] as FakeSocket;

describe('LiveClient', () => {
  beforeEach(() => {
    FakeSocket.instances = [];
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const create = () => new LiveClient((url) => new FakeSocket(url) as unknown as WebSocket, 'wss://host');

  it('se connecte avec le jeton et renvoie l’activité courante à l’ouverture', () => {
    const live = create();
    live.setActivity({ type: 'activity', game: 'fioles', key: 'c:1', state: 'ab', value: 1 });
    live.connect('tok en');
    expect(latest().url).toBe('wss://host/api/live?token=tok%20en');
    latest().open();
    expect(JSON.parse(latest().sent[0] ?? '')).toMatchObject({ type: 'activity', key: 'c:1' });
  });

  it('mémorise la présence et prévient les abonnés', () => {
    const live = create();
    const listener = vi.fn();
    live.subscribe(listener);
    live.connect('t');
    latest().open();
    const online = [{ player: 'abc123', name: 'A', game: null, key: null, state: null, value: 0 }];
    latest().receive({ type: 'presence', online });
    latest().receive({ type: 'inconnu' });
    expect(live.presence).toEqual(online);
    expect(listener).toHaveBeenCalledOnce();
  });

  it('envoie une réaction', () => {
    const live = create();
    live.connect('t');
    latest().open();
    live.react('fioles', 'c:1', 'thumbs');
    expect(JSON.parse(latest().sent.at(-1) ?? '')).toEqual({
      type: 'reaction',
      game: 'fioles',
      key: 'c:1',
      code: 'thumbs',
    });
  });

  it('envoie un message de salon', () => {
    const live = create();
    live.connect('t');
    latest().open();
    live.chat('bonjour');
    expect(JSON.parse(latest().sent.at(-1) ?? '')).toEqual({ type: 'chat', text: 'bonjour' });
  });

  it('envoie un ping régulier', () => {
    const live = create();
    live.connect('t');
    latest().open();
    vi.advanceTimersByTime(25_000);
    expect(latest().sent).toContain(PING);
  });

  it('redemande la liste des joueurs toutes les deux pings', () => {
    const live = create();
    live.connect('t');
    latest().open();
    vi.advanceTimersByTime(15_000);
    expect(latest().sent).not.toContain(JSON.stringify({ type: 'sync' }));
    vi.advanceTimersByTime(15_000);
    expect(latest().sent).toContain(JSON.stringify({ type: 'sync' }));
  });

  it('garde la connexion tant que le serveur répond aux pings', () => {
    const live = create();
    live.connect('t');
    latest().open();
    for (let ping = 0; ping < 4; ping++) {
      vi.advanceTimersByTime(15_000);
      latest().receiveRaw(PONG);
    }
    expect(FakeSocket.instances).toHaveLength(1);
    expect(latest().sent).toContain(PING);
  });

  it('se reconnecte quand une connexion ouverte ne répond plus', () => {
    const live = create();
    live.connect('t');
    latest().open();
    vi.advanceTimersByTime(45_000);
    expect(FakeSocket.instances).toHaveLength(2);
  });

  it('rouvre la connexion sur demande, sans laisser l’ancienne envoyer des pings', () => {
    const live = create();
    live.connect('t');
    latest().open();
    live.refresh();
    expect(FakeSocket.instances).toHaveLength(2);
    const fresh = latest();
    fresh.open();
    vi.advanceTimersByTime(15_000);
    expect(latest().sent.filter((message) => message === PING)).toHaveLength(1);
    expect(FakeSocket.instances).toHaveLength(2);
  });

  it('se reconnecte après une coupure, avec un délai croissant', () => {
    const live = create();
    live.connect('t');
    latest().close();
    vi.advanceTimersByTime(1000);
    expect(FakeSocket.instances).toHaveLength(2);
    latest().close();
    vi.advanceTimersByTime(1000);
    expect(FakeSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(1000);
    expect(FakeSocket.instances).toHaveLength(3);
  });

  it('ne se reconnecte pas après une déconnexion volontaire', () => {
    const live = create();
    live.connect('t');
    live.disconnect();
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.instances).toHaveLength(1);
    expect(live.presence).toEqual([]);
  });
});
