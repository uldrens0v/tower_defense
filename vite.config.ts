import { defineConfig, type Plugin } from 'vite';
import os from 'node:os';
import { MULTIPLAYER_ENABLED } from './src/core/Features';
import { WebSocket, WebSocketServer } from 'ws';

function getLanIp(): string {
  const nets = os.networkInterfaces();
  for (const net of Object.values(nets)) {
    for (const item of net ?? []) {
      if (item.family === 'IPv4' && !item.internal) return item.address;
    }
  }
  return '127.0.0.1';
}

function onlinePlugin(): Plugin {
  let defender: WebSocket | null = null;
  let attacker: WebSocket | null = null;

  const send = (ws: WebSocket | null, data: unknown): void => {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
  };

  const tryStart = (): void => {
    if (defender && attacker) {
      send(defender, { type: 'start' });
      send(attacker, { type: 'start' });
    }
  };

  return {
    name: 'tower-defense-online',
    configureServer(server) {
      const wss = new WebSocketServer({ noServer: true });

      server.middlewares.use('/online-ip', (_req, res) => {
        const port = server.config.server.port ?? 5173;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ip: getLanIp(), port }));
      });

      server.httpServer?.on('upgrade', (req, socket, head) => {
        if (!req.url?.startsWith('/online')) return;
        wss.handleUpgrade(req, socket, head, ws => {
          wss.emit('connection', ws, req);
        });
      });

      wss.on('connection', ws => {
        let role: 'defender' | 'attacker' | null = null;

        ws.on('message', raw => {
          const msg = JSON.parse(String(raw)) as {
            type: string;
            role?: 'defender' | 'attacker';
            action?: unknown;
          };

          if (msg.type === 'role') {
            role = msg.role ?? null;
            if (role === 'defender') {
              if (defender && defender !== ws) defender.close();
              defender = ws;
              const port = server.config.server.port ?? 5173;
              send(ws, { type: 'host_info', ip: getLanIp(), port });
              send(ws, { type: 'waiting' });
              tryStart();
            } else if (role === 'attacker') {
              if (!defender) {
                send(ws, { type: 'error', message: 'No hay defensor esperando en esta IP' });
                return;
              }
              if (attacker && attacker !== ws) attacker.close();
              attacker = ws;
              tryStart();
            }
            return;
          }

          if (msg.type === 'action' && msg.action) {
            const action = msg.action as { type?: string };
            const defenderAction = action.type === 'place_tower' || action.type === 'place_troop'
              || action.type === 'set_speed' || action.type === 'upgrade_tower';
            const attackerAction = action.type === 'spawn_enemy';
            if (role === 'defender' && defenderAction) send(attacker, { type: 'peer_action', action: msg.action });
            if (role === 'attacker' && attackerAction) send(defender, { type: 'peer_action', action: msg.action });
          }
        });

        ws.on('close', () => {
          if (ws === defender) defender = null;
          if (ws === attacker) attacker = null;
        });
      });
    },
  };
}

export default defineConfig({
  // IMPORTANT for Capacitor: assets must use relative paths inside the WebView
  base: './',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    // Chunk size warning threshold (Phaser is large)
    chunkSizeWarningLimit: 3000,
  },
  plugins: MULTIPLAYER_ENABLED ? [onlinePlugin()] : [],
  server: {
    port: 5173,
    host: true,
  },
});
