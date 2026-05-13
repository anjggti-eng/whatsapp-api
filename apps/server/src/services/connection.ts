import Redis from "ioredis"
import { WhatsAppConnection } from "@wa/whatsapp"
import type { ConnectionEvent } from "@wa/types"
import type { InstanceStatus } from "@wa/types"
import { config } from "../config.js"

type ConnectionEventHandler = (event: ConnectionEvent) => void

class ConnectionManager {
  private connections: Map<string, WhatsAppConnection> = new Map()
  private redis: Redis
  private onEvent: ConnectionEventHandler

  constructor(redis: Redis, onEvent: ConnectionEventHandler) {
    this.redis = redis
    this.onEvent = onEvent
  }

  async startSession(
    sessionId: string,
    tenantId: string
  ): Promise<WhatsAppConnection> {
    const existing = this.connections.get(sessionId)
    if (existing) {
      await existing.disconnect()
      this.connections.delete(sessionId)
    }

    const conn = new WhatsAppConnection({
      sessionId,
      tenantId,
      redis: this.redis,
      reconnectInterval: config.whatsapp.reconnectInterval,
      maxRetries: config.whatsapp.maxRetries,
      onEvent: (event) => {
        this.onEvent(event)
        this._updateStatus(event)
      },
      onMessage: async (msg) => {
        this.redis.publish(
          `wa:messages:${sessionId}`,
          JSON.stringify(msg)
        )
      },
    })

    this.connections.set(sessionId, conn)

    conn.connect().catch((err) => {
      console.error(`Failed to connect session ${sessionId}:`, err)
    })

    return conn
  }

  async stopSession(sessionId: string): Promise<void> {
    const conn = this.connections.get(sessionId)
    if (conn) {
      await conn.disconnect()
      this.connections.delete(sessionId)
    }
  }

  getSession(sessionId: string): WhatsAppConnection | undefined {
    return this.connections.get(sessionId)
  }

  getStatus(sessionId: string): InstanceStatus | null {
    const conn = this.connections.get(sessionId)
    return conn ? conn.status : null
  }

  getAllSessions(): Map<string, WhatsAppConnection> {
    return this.connections
  }

  private async _updateStatus(event: ConnectionEvent): Promise<void> {
    const key = `wa:status:${event.instanceId}`
    await this.redis.set(key, event.status, "EX", 300)
  }
}

export const connectionManager = new ConnectionManager(
  new Redis(config.redis.url),
  () => {}
)

export function setConnectionEventHandler(handler: ConnectionEventHandler) {
  (connectionManager as any).onEvent = handler
}
