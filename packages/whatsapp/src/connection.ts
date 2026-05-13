import Redis from "ioredis"
import {
  makeWASocket,
  DisconnectReason,
  fetchLatestBaileysVersion,
} from "@whiskeysockets/baileys"
import { Boom } from "@hapi/boom"
import { RedisAuthState } from "./auth.js"
import type { InstanceStatus, ConnectionEvent } from "@wa/types"
import pino from "pino"

const RECONNECT_INTERVAL = 3_000

interface ConnectionConfig {
  sessionId: string
  tenantId: string
  redis: Redis
  onEvent: (event: ConnectionEvent) => void
  onMessage: (msg: any) => void
}

export class WhatsAppConnection {
  private sock: ReturnType<typeof makeWASocket> | null = null
  private config: ConnectionConfig
  private logger: pino.Logger
  private _status: InstanceStatus = "disconnected"
  private _closed = false
  private auth!: RedisAuthState
  private saveState: (() => Promise<void>) | null = null

  constructor(config: ConnectionConfig) {
    this.config = config
    this.logger = pino({
      name: `wa:${config.sessionId}`,
      level: "info",
    })
  }

  get status(): InstanceStatus {
    return this._status
  }

  get socket() {
    return this.sock
  }

  async connect(): Promise<void> {
    this._closed = false
    this.auth = new RedisAuthState(this.config.redis, this.config.sessionId)
    const state = await this.auth.getState()

    this.saveState = async () => {
      if (this.sock?.authState?.creds) {
        await this.auth.setState(this.sock.authState)
      }
    }

    const { version, isLatest } = await fetchLatestBaileysVersion()
    this.logger.info({ version, isLatest }, "Baileys version")

    this.sock = makeWASocket({
      version,
      auth: { creds: state.creds, keys: state.keys },
      printQRInTerminal: true,
      logger: this.logger,
      defaultQueryTimeoutMs: 60_000,
      keepAliveIntervalMs: 25_000,
      markOnlineOnConnect: true,
      syncFullHistory: false,
      generateHighQualityLinkPreview: false,
      shouldIgnoreJid: () => false,
    })

    this.sock.ev.on("connection.update", async (update) => {
      const { connection, lastDisconnect, qr } = update

      if (qr) {
        this._status = "qr"
        this.config.onEvent({
          instanceId: this.config.sessionId,
          tenantId: this.config.tenantId,
          status: "qr",
          qrCode: qr,
        })
      }

      if (connection === "open") {
        this._status = "connected"
        this.logger.info("WhatsApp connected")
        const number = this.sock?.user?.id?.split(":")[0]
        this.config.onEvent({
          instanceId: this.config.sessionId,
          tenantId: this.config.tenantId,
          status: "connected",
          qrCode: number,
        })
      }

      if (connection === "close") {
        const code = (lastDisconnect?.error as Boom)?.output?.statusCode

        if (code === DisconnectReason.loggedOut) {
          this._status = "disconnected"
          this.logger.warn("Logged out")
          this.config.onEvent({
            instanceId: this.config.sessionId,
            tenantId: this.config.tenantId,
            status: "disconnected",
          })
          return
        }

        // For all other reasons (connectionReplaced, timeout, etc),
        // let Baileys handle reconnection internally
        this.logger.info({ code }, "Connection closed, waiting for Baileys reconnect")
        this._status = "connecting"

        // If Baileys doesn't reconnect in 15s, force restart
        setTimeout(() => {
          if (this._status === "connecting" && !this._closed) {
            this.logger.info("Baileys didn't reconnect, forcing restart")
            this.connect()
          }
        }, 15_000)
      }
    })

    this.sock.ev.on("creds.update", async () => {
      if (this.saveState) {
        await this.saveState()
      }
    })

    this.sock.ev.on("messages.upsert", async (m) => {
      for (const msg of m.messages) {
        if (!msg.key?.fromMe) {
          this.config.onMessage(msg)
        }
      }
    })
  }

  async disconnect(): Promise<void> {
    this._closed = true
    this._status = "disconnected"
    if (this.sock) {
      this.sock.end(new Error("Manual disconnect"))
      this.sock = null
    }
    this.config.onEvent({
      instanceId: this.config.sessionId,
      tenantId: this.config.tenantId,
      status: "disconnected",
    })
  }

  async sendMessage(to: string, content: string): Promise<any> {
    if (!this.sock || this._status !== "connected") {
      throw new Error("Instance not connected")
    }
    const jid = to.includes("@s.whatsapp.net") ? to : `${to}@s.whatsapp.net`
    return this.sock.sendMessage(jid, { text: content })
  }

  async sendMedia(
    to: string,
    type: "image" | "document" | "audio" | "video",
    url: string,
    caption?: string,
    fileName?: string
  ): Promise<any> {
    if (!this.sock || this._status !== "connected") {
      throw new Error("Instance not connected")
    }
    const jid = to.includes("@s.whatsapp.net") ? to : `${to}@s.whatsapp.net`
    const mediaMessage: Record<string, any> = { [type]: { url } }
    if (caption) mediaMessage.caption = caption
    if (fileName && type === "document") mediaMessage.fileName = fileName
    return this.sock.sendMessage(jid, mediaMessage)
  }
}
