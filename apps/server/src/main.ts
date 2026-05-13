import Fastify from "fastify"
import cors from "@fastify/cors"
import rateLimit from "@fastify/rate-limit"
import websocket from "@fastify/websocket"
import swagger from "@fastify/swagger"
import swaggerUi from "@fastify/swagger-ui"

import { config } from "./config.js"
import { db } from "./db/client.js"
import { initQueue } from "./services/queue.js"
import { instanceRoutes } from "./routes/instance.js"
import { messageRoutes } from "./routes/message.js"
import { campaignRoutes } from "./routes/campaign.js"
import { webhookRoutes } from "./routes/webhook.js"
import { setupWebSocket, broadcastQR, broadcastDashboard } from "./ws/handler.js"
import { connectionManager, setConnectionEventHandler } from "./services/connection.js"
import { triggerWebhook } from "./services/webhook.js"

async function main() {
  const app = Fastify({
    logger: {
      level: config.env === "production" ? "info" : "debug",
      transport:
        config.env !== "production"
          ? { target: "pino-pretty", options: { colorize: true } }
          : undefined,
    },
  })

  // ─── Plugins ──────────────────────────────
  await app.register(cors, { origin: true })
  await app.register(rateLimit, { max: 100, timeWindow: "1 minute" })
  await app.register(websocket)
  await app.register(swagger, {
    openapi: {
      info: {
        title: "WhatsApp Multi-Session API",
        version: "1.0.0",
        description: "API Universal WhatsApp Multi-Session",
      },
    },
  })
  await app.register(swaggerUi, { routePrefix: "/docs" })

  // ─── Auth middleware ────────────────────────
  app.addHook("onRequest", async (req, reply) => {
    if (req.url === "/docs" || req.url.startsWith("/docs/")) return
    if (req.url === "/health") return

    const key = req.headers["x-api-key"] as string
    if (key && key !== config.apiKey) {
      return reply.status(401).send({ error: "Invalid API key" })
    }
  })

  // ─── Health ────────────────────────────────
  app.get("/health", async () => ({
    status: "ok",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  }))

  // ─── Metrics ───────────────────────────────
  app.get("/metrics", async () => {
    const redisHealth = await checkRedis()
    const queueHealth = await checkQueue()

    return {
      connections: connectionManager.getAllSessions().size,
      redis: redisHealth,
      queue: queueHealth,
      memory: process.memoryUsage(),
    }
  })

  // ─── Routes ────────────────────────────────
  await app.register(instanceRoutes)
  await app.register(messageRoutes)
  await app.register(campaignRoutes)
  await app.register(webhookRoutes)

  // ─── WebSocket ─────────────────────────────
  setupWebSocket(app)

  // ─── Connection event handler ──────────────
  setConnectionEventHandler(async (event) => {
    if (event.qrCode && event.qrCode.length > 50) {
      broadcastQR(event.instanceId, event.qrCode)
    }

    broadcastDashboard(event.tenantId, {
      type: "connection",
      instanceId: event.instanceId,
      status: event.status,
      timestamp: new Date().toISOString(),
    })
  })

  // ─── Init ──────────────────────────────────
  await initQueue()

  try {
    await app.listen({ port: config.port, host: "0.0.0.0" })
    console.log(`[Server] Running on port ${config.port}`)
    console.log(`[Server] Docs at http://localhost:${config.port}/docs`)
  } catch (err) {
    app.log.error(err)
    process.exit(1)
  }
}

async function checkRedis(): Promise<string> {
  try {
    const redis = (await import("ioredis")).default
    const r = new redis(config.redis.url)
    await r.ping()
    await r.quit()
    return "ok"
  } catch {
    return "error"
  }
}

async function checkQueue(): Promise<string> {
  try {
    const amqp = await import("amqplib")
    const conn = await amqp.connect(config.rabbitmq.url)
    await conn.close()
    return "ok"
  } catch {
    return "error"
  }
}

main().catch(console.error)
