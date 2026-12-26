export type OnlineRole = 'defender' | 'attacker';

export type OnlineAction =
  | { type: 'spawn_enemy'; enemyId: string }
  | { type: 'set_speed'; speed: 1 | 3 }
  | { type: 'upgrade_tower'; towerId: string; level: number }
  | { type: 'place_tower'; towerId: string; gridX: number; gridY: number }
  | { type: 'place_troop'; characterId: string; gridX: number; gridY: number };

type ServerMessage =
  | { type: 'host_info'; ip: string; port: number }
  | { type: 'waiting' }
  | { type: 'start' }
  | { type: 'peer_action'; action: OnlineAction }
  | { type: 'error'; message: string };

export type OnlineStatus =
  | { type: 'host_info'; ip: string; port: number }
  | { type: 'waiting' }
  | { type: 'start' }
  | { type: 'error'; message: string }
  | { type: 'closed' }
  | { type: 'connected_socket' };

export class OnlineClient {
  private ws: WebSocket | null = null;
  private actionHandlers: ((action: OnlineAction) => void)[] = [];
  private statusHandlers: ((status: OnlineStatus) => void)[] = [];

  connect(role: OnlineRole, hostInput?: string): void {
    this.disconnect();
    const host = this.buildHost(hostInput);
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.ws = new WebSocket(`${protocol}//${host}/online`);

    this.ws.addEventListener('open', () => {
      this.emitStatus({ type: 'connected_socket' });
      this.ws?.send(JSON.stringify({ type: 'role', role }));
    });

    this.ws.addEventListener('message', event => {
      const msg = JSON.parse(String(event.data)) as ServerMessage;
      if (msg.type === 'peer_action') {
        this.actionHandlers.forEach(handler => handler(msg.action));
      } else {
        this.emitStatus(msg);
      }
    });

    this.ws.addEventListener('close', () => this.emitStatus({ type: 'closed' }));
    this.ws.addEventListener('error', () => this.emitStatus({ type: 'error', message: 'No se pudo conectar' }));
  }

  sendAction(action: OnlineAction): void {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'action', action }));
  }

  onAction(handler: (action: OnlineAction) => void): void {
    this.actionHandlers.push(handler);
  }

  onStatus(handler: (status: OnlineStatus) => void): void {
    this.statusHandlers.push(handler);
  }

  disconnect(): void {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  private emitStatus(status: OnlineStatus): void {
    this.statusHandlers.forEach(handler => handler(status));
  }

  private buildHost(hostInput?: string): string {
    const fallbackPort = window.location.port || (window.location.protocol === 'https:' ? '443' : '80');
    const raw = (hostInput?.trim() || window.location.host).replace(/^https?:\/\//, '').replace(/^wss?:\/\//, '');
    if (raw.includes(':')) return raw;
    return `${raw}:${fallbackPort}`;
  }
}
