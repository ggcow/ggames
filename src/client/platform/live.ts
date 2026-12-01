// Connexion temps réel : présence des joueurs et notifications de changement.
// Se reconnecte automatiquement avec un délai croissant ; envoie un ping régulier.

import {
  type ClientMessage,
  type GameId,
  PING,
  PONG,
  type Presence,
  parseServerMessage,
  ROUTES,
  type ServerMessage,
} from '../../shared/platform/protocol.ts';
import type { ReactionCode } from '../../shared/platform/reactions.ts';

export type LiveListener = (message: ServerMessage) => void;

export type SocketFactory = (url: string) => WebSocket;

const PING_INTERVAL_MS = 15_000;

/**
 * Silence toléré du serveur avant de tenir la connexion pour morte : le serveur répond à chaque ping, donc une
 * connexion ouverte mais muette (réseau coupé, onglet suspendu) ne se répare pas d'elle-même.
 */
const SILENCE_TIMEOUT_MS = 2 * PING_INTERVAL_MS;

/**
 * Une liste de présence redemandée au serveur tous les deux battements : même si une diffusion s'est perdue, la
 * liste des joueurs en ligne se replace d'elle-même, sans que l'on touche à la page.
 */
const SYNC_EVERY_BEATS = 2;
const MAX_RETRY_MS = 30_000;

export class LiveClient {
  private readonly createSocket: SocketFactory;
  private readonly baseUrl: string;
  private readonly listeners = new Set<LiveListener>();
  private socket: WebSocket | null = null;
  private token: string | null = null;
  private retryMs = 1000;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private lastActivity: ClientMessage = { type: 'idle' };
  private online: Presence[] = [];
  private lastSeenAt = 0;

  constructor(createSocket: SocketFactory, baseUrl: string) {
    this.createSocket = createSocket;
    this.baseUrl = baseUrl;
  }

  get presence(): readonly Presence[] {
    return this.online;
  }

  subscribe(listener: LiveListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  connect(token: string): void {
    this.disconnect();
    this.token = token;
    this.open();
  }

  disconnect(): void {
    this.token = null;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.retryTimer = null;
    this.pingTimer = null;
    this.socket?.close(1000, 'logout');
    this.socket = null;
    this.online = [];
  }

  /**
   * Rouvre la connexion pour recevoir une présence à jour, par exemple au retour sur l'onglet : une liste de
   * joueurs manquée pendant la suspension de la page ne se rattrape pas autrement.
   */
  refresh(): void {
    if (!this.token || this.socket?.readyState === WebSocket.CONNECTING) return;
    const socket = this.socket;
    this.socket = null;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.retryTimer = null;
    this.pingTimer = null;
    this.retryMs = 1000;
    socket?.close(1000, 'refresh');
    this.open();
  }

  /** Déclare ce que fait le joueur ; renvoyé automatiquement après une reconnexion. */
  setActivity(activity: ClientMessage): void {
    this.lastActivity = activity;
    this.send(activity);
  }

  /** Envoie une réaction de course ; perdue si la connexion est fermée. */
  react(game: GameId, key: string, code: ReactionCode): void {
    this.send({ type: 'reaction', game, key, code });
  }

  /** Envoie un message au salon global ; perdu si la connexion est fermée. */
  chat(text: string): void {
    this.send({ type: 'chat', text });
  }

  private open(): void {
    if (!this.token) return;
    const socket = this.createSocket(`${this.baseUrl}${ROUTES.live}?token=${encodeURIComponent(this.token)}`);
    this.socket = socket;
    socket.addEventListener('open', () => {
      this.retryMs = 1000;
      this.lastSeenAt = Date.now();
      this.send(this.lastActivity);
      let beats = 0;
      this.pingTimer = setInterval(() => {
        if (Date.now() - this.lastSeenAt > SILENCE_TIMEOUT_MS) {
          this.refresh();
          return;
        }
        this.socket?.send(PING);
        beats++;
        if (beats % SYNC_EVERY_BEATS === 0) this.send({ type: 'sync' });
      }, PING_INTERVAL_MS);
    });
    socket.addEventListener('message', (event: MessageEvent<unknown>) => {
      this.lastSeenAt = Date.now();
      if (typeof event.data === 'string' && event.data === PONG) return;
      const message = typeof event.data === 'string' ? parseServerMessage(event.data) : null;
      if (!message) return;
      if (message.type === 'presence') this.online = message.online;
      for (const listener of this.listeners) listener(message);
    });
    socket.addEventListener('close', () => {
      if (this.socket !== socket) return;
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = null;
      this.socket = null;
      if (!this.token) return;
      this.retryTimer = setTimeout(() => this.open(), this.retryMs);
      this.retryMs = Math.min(this.retryMs * 2, MAX_RETRY_MS);
    });
  }

  private send(message: ClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }
}
