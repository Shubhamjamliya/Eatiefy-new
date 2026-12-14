import http from 'http';
import express from 'express';
import dns from "node:dns/promises";
dns.setServers(["8.8.8.8", "1.1.1.1"]);
import { config } from './src/config/env.js';
import { connectRedis, closeRedis } from './src/config/redis.js';
import { initSocket, getSocketBridgeKey } from './src/config/socket.js';
import { logger } from './src/utils/logger.js';
import { loadEnvFromDb } from './src/config/envLoader.js';
import { connectDB, disconnectDB } from './src/config/db.js';
import { initializeFirebaseRealtime } from './src/config/firebase.js';

const app = express();

// Healthcheck route
app.get('/health', (req, res) => {
    res.json({ status: 'ok', service: 'socket', port: config.socketPort || 5001 });
});

const startSocketServer = async () => {
    try {
        logger.info(
            `[Bootstrap] Starting dedicated socket server redisEnabled=${config.redisEnabled} host=${config.host || '127.0.0.1'} socketPort=${config.socketPort || 5001}`
        );
        await connectDB();
        await loadEnvFromDb();
        initializeFirebaseRealtime();

        const httpServer = http.createServer(app);

        if (config.redisEnabled) {
            logger.info('[Bootstrap] Redis is enabled for dedicated socket server; connecting Redis client');
            await connectRedis();
        } else {
            logger.warn('[Bootstrap] Redis is disabled for dedicated socket server; sockets will run in local in-memory mode only');
        }

        logger.info('[Bootstrap] Initializing Socket.IO infrastructure on dedicated socket server');
        const ioServer = await initSocket(httpServer);

        // Receives emits from the API process when Redis is off (see getIO() bridge).
        // Loopback callers with the shared key only.
        const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
        app.post('/internal/emit', express.json({ limit: '2mb' }), (req, res) => {
            if (!LOOPBACK.has(req.socket.remoteAddress) || req.get('x-socket-bridge-key') !== getSocketBridgeKey()) {
                return res.status(403).json({ ok: false });
            }
            const { rooms: roomList, event, payload } = req.body || {};
            if (typeof event !== 'string' || !event) return res.status(400).json({ ok: false });
            const target = Array.isArray(roomList) && roomList.length ? ioServer.to(roomList.map(String)) : ioServer;
            target.emit(event, payload);
            const delivered = Array.isArray(roomList)
                ? roomList.reduce((n, r) => n + (ioServer.sockets.adapter.rooms.get(String(r))?.size || 0), 0)
                : ioServer.engine.clientsCount;
            logger.info(`[SocketBridge] ${event} -> ${(roomList || []).join(',') || '(all)'} (${delivered} socket(s))`);
            return res.json({ ok: true, delivered });
        });

        const port = config.socketPort || 5001;
        httpServer.listen(port, config.host || '127.0.0.1', () => {
            logger.info(`Dedicated Socket.IO Server running on ${config.host || '127.0.0.1'}:${port}`);
        });

        const shutdown = async () => {
            logger.info('Shutting down Socket.IO Server');
            httpServer.close(async () => {
                await disconnectDB();
                if (config.redisEnabled) {
                    await closeRedis();
                }
                process.exit(0);
            });
        };
        process.on('SIGINT', shutdown);
        process.on('SIGTERM', shutdown);

    } catch (err) {
        logger.error(`Socket Server startup error: ${err.message}`);
        process.exit(1);
    }
};

startSocketServer();

