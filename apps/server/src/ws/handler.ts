import type { FastifyInstance } from "fastify"
import type { WebSocket } from "ws"
import { connectionManager } from "../services/connection.js"
import Redis from "ioredis"
import { config } from "../config.js"

const redis = new Redis(config.redis.url)
redis.on("error", () => {})

// Map<instanceId, Set<WebSocket>>
const qrClients = new Map<string, Set<WebSocket>>()
const messageClients = new Map<string, Set<WebSocket>>()

export function setupWebSocket(app: FastifyInstance) {
  // QR Code stream
  app.get("/ws/qr/:instanceId", { websocket: true }, (socket, req) => {
    const { instanceId } = req.params as any

    if (!qrClients.has(instanceId)) {
      qrClients.set(instanceId, new Set())
    }
    qrClients.get(instanceId)!.add(socket)

    socket.on("close", () => {
      qrClients.get(instanceId)?.delete(socket)
    })
  })

  // Message stream
  app.get("/ws/messages/:instanceId", { websocket: true }, (socket, req) => {
    const { instanceId } = req.params as any

    if (!messageClients.has(instanceId)) {
      messageClients.set(instanceId, new Set())
    }
    messageClients.get(instanceId)!.add(socket)

    const subscriber = new Redis(config.redis.url)
    subscriber.on("error", () => {})
    subscriber.subscribe(`wa:messages:${instanceId}`)
    subscriber.on("message", (_channel, message) => {
      try {
        if (socket.readyState === socket.OPEN) socket.send(message)
      } catch {}
    })

    socket.on("close", () => {
      messageClients.get(instanceId)?.delete(socket)
      subscriber.unsubscribe()
      subscriber.quit()
    })
  })

  // Dashboard realtime
  app.get("/ws/dashboard/:tenantId", { websocket: true }, (socket, req) => {
    const { tenantId } = req.params as any
    const subscriber = new Redis(config.redis.url)
    subscriber.on("error", () => {})

    subscriber.subscribe(`wa:dashboard:${tenantId}`)
    subscriber.on("message", (_channel, message) => {
      try {
        if (socket.readyState === socket.OPEN) socket.send(message)
      } catch {}
    })

    // Send status update every 5s
    const interval = setInterval(() => {
      try {
        const statuses: Record<string, string> = {}
        for (const [id, conn] of connectionManager.getAllSessions()) {
          statuses[id] = conn.status
        }
        if (socket.readyState === socket.OPEN) {
          socket.send(JSON.stringify({ type: "status", data: statuses }))
        }
      } catch {}
    }, 5000)

    socket.on("close", () => {
      clearInterval(interval)
      subscriber.unsubscribe()
      subscriber.quit()
    })
  })
}

// Called when a connection event happens
export function broadcastQR(instanceId: string, qrCode: string) {
  const clients = qrClients.get(instanceId)
  if (!clients) return

  const message = JSON.stringify({ type: "qr", qrCode })
  for (const ws of clients) {
    try {
      if (ws.readyState === ws.OPEN) ws.send(message)
    } catch {}
  }
}

export function broadcastDashboard(tenantId: string, data: unknown) {
  const message = JSON.stringify(data)
  redis.publish(`wa:dashboard:${tenantId}`, message).catch(() => {})
}
