import type { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { verifyBearerToken, verifyShopOwnership } from './auth.ts';

interface ClientSubscriptions {
  shopIds: Set<string>;
  orderCodes: Set<string>;
}

const clients = new Map<WebSocket, ClientSubscriptions>();

export function initWebSocketServer(httpServer: HttpServer): void {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (ws) => {
    clients.set(ws, { shopIds: new Set(), orderCodes: new Set() });

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          shopId?: string;
          orderCode?: string;
          token?: string;
        };

        const sub = clients.get(ws);
        if (!sub) return;

        if (msg.type === 'subscribe:shop' && msg.shopId && msg.token) {
          try {
            const decoded = await verifyBearerToken(msg.token);
            const ownsShop = await verifyShopOwnership(msg.token, decoded.uid, msg.shopId);
            if (ownsShop) {
              sub.shopIds.add(msg.shopId);
              ws.send(JSON.stringify({ type: 'subscribed:shop', shopId: msg.shopId }));
            } else {
              ws.send(JSON.stringify({ type: 'error', message: 'Forbidden shop subscription' }));
            }
          } catch {
            ws.send(JSON.stringify({ type: 'error', message: 'Invalid auth token' }));
          }
        }

        if (msg.type === 'subscribe:order' && msg.orderCode) {
          if (/^[A-Z0-9-]{6,32}$/.test(msg.orderCode)) {
            sub.orderCodes.add(msg.orderCode);
            ws.send(JSON.stringify({ type: 'subscribed:order', orderCode: msg.orderCode }));
          }
        }
      } catch {
        // Ignore malformed messages
      }
    });

    ws.on('close', () => {
      clients.delete(ws);
    });
  });
}

export function broadcastToShop(shopId: string, event: Record<string, unknown>): void {
  const payload = JSON.stringify(event);
  for (const [ws, sub] of clients.entries()) {
    if (ws.readyState === WebSocket.OPEN && sub.shopIds.has(shopId)) {
      ws.send(payload);
    }
  }
}

export function broadcastToOrder(orderCode: string, event: Record<string, unknown>): void {
  const payload = JSON.stringify(event);
  for (const [ws, sub] of clients.entries()) {
    if (ws.readyState === WebSocket.OPEN && sub.orderCodes.has(orderCode)) {
      ws.send(payload);
    }
  }
}
