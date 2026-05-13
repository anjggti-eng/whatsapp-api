import Fastify from "fastify"
import cors from "@fastify/cors"
import websocket from "@fastify/websocket"
import staticFiles from "@fastify/static"
import multipart from "@fastify/multipart"
import Redis from "ioredis"
import { WhatsAppConnection } from "@wa/whatsapp"
import { nanoid } from "nanoid"
import { setupWebSocket, broadcastQR, broadcastDashboard } from "./ws/handler.js"
import { join, dirname, extname } from "path"
import { fileURLToPath } from "url"
import { createWriteStream, existsSync, mkdirSync } from "fs"

const __dirname = dirname(fileURLToPath(import.meta.url))
const uploadDir = join(__dirname, "../uploads")
if (!existsSync(uploadDir)) mkdirSync(uploadDir, { recursive: true })

process.on("unhandledRejection", (err) => {
  console.error("[dev] Unhandled rejection:", err)
})
process.on("uncaughtException", (err) => {
  console.error("[dev] Uncaught exception:", err)
})

const app = Fastify({ logger: { transport: { target: "pino-pretty" } } })
const redis = new Redis("redis://localhost:6379/0")
redis.on("error", () => {})
const port = 3000

// ─── In-memory store ───────────────────────
const instances = new Map<string, any>()
const connections = new Map<string, WhatsAppConnection>()
const tenants = new Map<string, any>()
tenants.set("tenant_default", { id: "tenant_default", name: "Default", apiKey: "dev-key" })

// ─── Plugins ────────────────────────────────
await app.register(cors, { origin: true })
await app.register(websocket)
await app.register(multipart, { limits: { fileSize: 50 * 1024 * 1024 } })
await app.register(staticFiles, {
  root: join(__dirname, "../public"),
  prefix: "/",
})
await app.register(staticFiles, {
  root: uploadDir,
  prefix: "/uploads/",
  decorateReply: false,
})

app.addContentTypeParser("application/json", { parseAs: "string" }, (req, body: string, done) => {
  try {
    done(null, body ? JSON.parse(body) : {})
  } catch (err: any) {
    done(err, undefined)
  }
})

// ─── Auth ────────────────────────────────────
app.addHook("onRequest", async (req, reply) => {
  const url = req.url
  if (url === "/health" || url === "/" || url.startsWith("/index.html") || url.startsWith("/favicon")) return
  const key = req.headers["x-api-key"] as string
  if (key && key !== "dev-key") {
    return reply.status(401).send({ error: "Invalid API key" })
  }
})

// ─── Health ──────────────────────────────────
app.get("/health", async () => ({ status: "ok", uptime: process.uptime(), port }))

// ─── Instances ───────────────────────────────
app.post("/instances", async (req: any, reply) => {
  const tenantId = (req.headers["x-tenant-id"] as string) || "tenant_default"
  const { name, webhookUrl, fallbackInstanceId } = req.body || {}
  const id = nanoid()
  const instance = {
    id, tenantId, name: name || "WhatsApp",
    status: "disconnected", number: null,
    webhookUrl, webhookEnabled: false,
    fallbackInstanceId,
    createdAt: new Date().toISOString(),
  }
  instances.set(id, instance)
  return reply.status(201).send(instance)
})

app.get("/instances", async (req, reply) => {
  const tenantId = req.headers["x-tenant-id"] as string
  const list = Array.from(instances.values()).filter(
    (i) => i.tenantId === (tenantId || "tenant_default")
  )
  return reply.send(list)
})

app.get("/instances/:id", async (req: any, reply) => {
  const inst = instances.get(req.params.id)
  if (!inst) return reply.status(404).send({ error: "Not found" })
  const conn = connections.get(req.params.id)
  return reply.send({ ...inst, status: conn?.status || inst.status })
})

app.post("/instances/:id/connect", async (req: any, reply) => {
  const inst = instances.get(req.params.id)
  if (!inst) return reply.status(404).send({ error: "Not found" })
  const existing = connections.get(req.params.id)
  if (existing) await existing.disconnect()
  const conn = new WhatsAppConnection({
    sessionId: req.params.id,
    tenantId: inst.tenantId,
    redis,
    reconnectInterval: 3000,
    maxRetries: 3,
    onEvent: (event) => {
      inst.status = event.status
      if (event.qrCode) broadcastQR(event.instanceId, event.qrCode)
      broadcastDashboard(event.tenantId, { type: "connection", ...event })
    },
    onMessage: (msg) => {
      handleIncomingMessage(req.params.id, msg)
    },
  })
  connections.set(req.params.id, conn)
  conn.connect()
  return reply.send({ status: "connecting" })
})

app.post("/instances/:id/disconnect", async (req: any, reply) => {
  const conn = connections.get(req.params.id)
  if (conn) { await conn.disconnect(); connections.delete(req.params.id) }
  const inst = instances.get(req.params.id)
  if (inst) inst.status = "disconnected"
  return reply.send({ status: "disconnected" })
})

app.delete("/instances/:id", async (req: any, reply) => {
  const conn = connections.get(req.params.id)
  if (conn) { await conn.disconnect(); connections.delete(req.params.id) }
  instances.delete(req.params.id)
  return reply.status(204).send()
})

app.patch("/instances/:id", async (req: any, reply) => {
  const inst = instances.get(req.params.id)
  if (!inst) return reply.status(404).send({ error: "Not found" })
  Object.assign(inst, req.body, { updatedAt: new Date().toISOString() })
  reply.send(inst)
})

// ─── Upload ──────────────────────────────────
app.post("/upload", async (req: any, reply) => {
  const data = await req.file()
  if (!data) return reply.status(400).send({ error: "No file uploaded" })
  const ext = extname(data.filename) || ".bin"
  const id = nanoid()
  const fileName = `${id}${ext}`
  const filePath = join(uploadDir, fileName)
  const writeStream = createWriteStream(filePath)
  await new Promise<void>((resolve, reject) => {
    data.file.pipe(writeStream)
    data.file.on("end", resolve)
    data.file.on("error", reject)
    writeStream.on("error", reject)
  })
  const mime = data.mimetype || "application/octet-stream"
  const url = `/uploads/${fileName}`
  const mediaType = mime.startsWith("image/") ? "image" : mime.startsWith("video/") ? "video" : mime.startsWith("audio/") ? "audio" : "document"
  return reply.send({ url, fileName: data.filename, mime, mediaType })
})

// ─── Campaigns ────────────────────────────────
interface CampaignContact {
  phone: string
  status: "pending" | "sent" | "failed"
  error?: string
  sentAt?: string
}

interface Campaign {
  id: string
  tenantId: string
  instanceId: string
  name: string
  messageType: string
  messageContent: string
  mediaUrl?: string
  mediaType?: string
  mediaFileName?: string
  contacts: CampaignContact[]
  status: "pending" | "scheduled" | "running" | "completed" | "cancelled" | "partial"
  scheduledAt?: string
  stats: { total: number; sent: number; failed: number }
  createdAt: string
  updatedAt: string
}

const campaigns = new Map<string, Campaign>()
let campaignCancelFlags = new Map<string, boolean>()
let messageRateCount = 0
let messageRateReset = Date.now() + 60000

function checkRateLimit(): number {
  const now = Date.now()
  if (now > messageRateReset) {
    messageRateCount = 0
    messageRateReset = now + 60000
  }
  messageRateCount++
  if (messageRateCount > 20) return 5000
  return Math.floor(Math.random() * 2000) + 1000
}

app.post("/campaigns", async (req: any, reply) => {
  const tenantId = req.headers["x-tenant-id"] || "tenant_default"
  const { instanceId, name, messageType, messageContent, contacts, mediaUrl, mediaType, mediaFileName, scheduledAt } = req.body || {}
  if (!instanceId || !name || !contacts?.length) {
    return reply.status(400).send({ error: "Missing fields" })
  }
  if (!messageContent && !mediaUrl) {
    return reply.status(400).send({ error: "Provide messageContent or mediaUrl" })
  }
  const id = nanoid()
  const now = new Date().toISOString()
  let status: Campaign["status"] = "pending"
  if (scheduledAt && new Date(scheduledAt) > new Date()) {
    status = "scheduled"
  }
  const campaign: Campaign = {
    id, tenantId, instanceId, name,
    messageType: messageType || (mediaUrl ? mediaType || "image" : "text"),
    messageContent: messageContent || "",
    mediaUrl, mediaType: mediaType || (mediaUrl ? "image" : undefined),
    mediaFileName,
    contacts: contacts.map((p: string) => ({ phone: p, status: "pending" })),
    status,
    scheduledAt,
    stats: { total: contacts.length, sent: 0, failed: 0 },
    createdAt: now, updatedAt: now,
  }
  campaigns.set(id, campaign)
  if (status === "pending") {
    processCampaign(id).catch((err) => console.error(`[campaign ${id}] Fatal:`, err))
  }
  return reply.status(201).send({
    id: campaign.id, name: campaign.name, status: campaign.status,
    scheduledAt: campaign.scheduledAt, stats: campaign.stats,
  })
})

app.get("/campaigns", async (req: any, reply) => {
  const tenantId = req.headers["x-tenant-id"] || "tenant_default"
  const list = Array.from(campaigns.values())
    .filter((c) => c.tenantId === tenantId)
    .map(({ contacts, ...rest }) => rest)
  return reply.send(list)
})

app.get("/campaigns/:id", async (req: any, reply) => {
  const campaign = campaigns.get(req.params.id)
  if (!campaign) return reply.status(404).send({ error: "Not found" })
  return reply.send(campaign)
})

app.patch("/campaigns/:id", async (req: any, reply) => {
  const campaign = campaigns.get(req.params.id)
  if (!campaign) return reply.status(404).send({ error: "Not found" })
  if (req.body?.status === "cancelled" && (campaign.status === "running" || campaign.status === "scheduled")) {
    campaignCancelFlags.set(req.params.id, true)
    campaign.status = "cancelled"
    campaign.updatedAt = new Date().toISOString()
  }
  if (req.body?.scheduledAt) {
    campaign.scheduledAt = req.body.scheduledAt
    campaign.status = "scheduled"
    campaign.updatedAt = new Date().toISOString()
  }
  return reply.send(campaign)
})

async function processCampaign(campaignId: string) {
  try {
    const campaign = campaigns.get(campaignId)
    if (!campaign) return

    let conn = connections.get(campaign.instanceId)
    const inst = instances.get(campaign.instanceId)

    if ((!conn || conn.status !== "connected") && inst && inst.fallbackInstanceId) {
      const fallbackConn = connections.get(inst.fallbackInstanceId)
      if (fallbackConn && fallbackConn.status === "connected") {
        conn = fallbackConn
        campaign.instanceId = inst.fallbackInstanceId
      }
    }

    if (!conn || conn.status !== "connected") {
      campaign.status = "failed"
      campaign.updatedAt = new Date().toISOString()
      broadcastDashboard(campaign.tenantId, { type: "campaign", id: campaignId, status: "failed", reason: "Instance not connected" })
      return
    }

    campaign.status = "running"
    campaign.updatedAt = new Date().toISOString()
    broadcastDashboard(campaign.tenantId, { type: "campaign", id: campaignId, status: "running", stats: campaign.stats })

    for (const contact of campaign.contacts) {
      if (campaignCancelFlags.get(campaignId)) { campaignCancelFlags.delete(campaignId); break }

      try {
        if (campaign.mediaUrl && campaign.mediaType) {
          await conn.sendMedia(
            contact.phone,
            campaign.mediaType as any,
            `http://localhost:${port}${campaign.mediaUrl}`,
            campaign.messageContent || undefined,
            campaign.mediaFileName
          )
        } else {
          await conn.sendMessage(contact.phone, campaign.messageContent)
        }
        contact.status = "sent"
        contact.sentAt = new Date().toISOString()
        campaign.stats.sent++
      } catch (err: any) {
        contact.status = "failed"
        contact.error = err.message
        campaign.stats.failed++
      }
      campaign.updatedAt = new Date().toISOString()
      broadcastDashboard(campaign.tenantId, { type: "campaign_progress", id: campaignId, stats: campaign.stats })

      if (campaign.stats.sent + campaign.stats.failed < campaign.stats.total) {
        const delay = checkRateLimit()
        await new Promise((r) => setTimeout(r, delay))
      }
    }

    campaignCancelFlags.delete(campaignId)
    if (campaign.stats.failed === 0) campaign.status = "completed"
    else if (campaign.stats.sent === 0) campaign.status = "failed"
    else campaign.status = "partial"
    campaign.updatedAt = new Date().toISOString()
    broadcastDashboard(campaign.tenantId, { type: "campaign", id: campaignId, status: campaign.status, stats: campaign.stats })
  } catch (err) {
    console.error(`[campaign ${campaignId}] Error:`, err)
    const campaign = campaigns.get(campaignId)
    if (campaign) {
      campaign.status = "failed"
      campaign.updatedAt = new Date().toISOString()
    }
  }
}

// ─── Scheduler ────────────────────────────────
setInterval(() => {
  try {
    const now = new Date()
    for (const [id, c] of campaigns) {
      if (c.status === "scheduled" && c.scheduledAt && new Date(c.scheduledAt) <= now) {
        c.status = "pending"
        processCampaign(id).catch((err) => console.error(`[scheduler campaign ${id}]`, err))
      }
    }
  } catch (err) {
    console.error("[scheduler] Error:", err)
  }
}, 15000)

// ─── Chatbot (Auto-reply) ─────────────────────
interface ChatbotRule {
  id: string
  tenantId: string
  instanceId: string
  name: string
  keyword: string
  matchType: "exact" | "contains" | "starts"
  responseType: "text" | "media"
  responseContent: string
  mediaUrl?: string
  mediaType?: string
  isActive: boolean
  createdAt: string
}

const chatbotRules = new Map<string, ChatbotRule>()

app.get("/chatbot-rules", async (req: any, reply) => {
  const tenantId = req.headers["x-tenant-id"] || "tenant_default"
  return reply.send(Array.from(chatbotRules.values()).filter(r => r.tenantId === tenantId))
})

app.post("/chatbot-rules", async (req: any, reply) => {
  const tenantId = req.headers["x-tenant-id"] || "tenant_default"
  const { instanceId, name, keyword, matchType, responseType, responseContent, mediaUrl, mediaType, isActive } = req.body || {}
  if (!instanceId || !name || !keyword || !responseContent) {
    return reply.status(400).send({ error: "Missing fields" })
  }
  const id = nanoid()
  const rule: ChatbotRule = {
    id, tenantId, instanceId, name, keyword,
    matchType: matchType || "contains",
    responseType: responseType || "text",
    responseContent, mediaUrl, mediaType,
    isActive: isActive !== false,
    createdAt: new Date().toISOString(),
  }
  chatbotRules.set(id, rule)
  return reply.status(201).send(rule)
})

app.delete("/chatbot-rules/:id", async (req: any, reply) => {
  chatbotRules.delete(req.params.id)
  return reply.status(204).send()
})

app.patch("/chatbot-rules/:id", async (req: any, reply) => {
  const rule = chatbotRules.get(req.params.id)
  if (!rule) return reply.status(404).send({ error: "Not found" })
  Object.assign(rule, req.body, { updatedAt: new Date().toISOString() })
  return reply.send(rule)
})

function handleIncomingMessage(instanceId: string, msg: any) {
  try {
    const text = msg.message?.conversation || msg.message?.extendedTextMessage?.text || ""
    if (!text) { redis.publish(`wa:messages:${instanceId}`, JSON.stringify(msg)).catch(() => {}); return }

    for (const rule of chatbotRules.values()) {
      if (!rule.isActive || rule.instanceId !== instanceId) continue
      let match = false
      const lower = text.toLowerCase()
      const kw = rule.keyword.toLowerCase()
      if (rule.matchType === "exact") match = lower === kw
      else if (rule.matchType === "starts") match = lower.startsWith(kw)
      else match = lower.includes(kw)
      if (!match) continue

      const conn = connections.get(instanceId)
      if (!conn || conn.status !== "connected") break
      const from = msg.key?.remoteJid
      if (!from) break

      if (rule.responseType === "media" && rule.mediaUrl) {
        conn.sendMedia(from, (rule.mediaType || "image") as any, `http://localhost:${port}${rule.mediaUrl}`, rule.responseContent).catch(() => {})
      } else {
        conn.sendMessage(from, rule.responseContent).catch(() => {})
      }
      break
    }
    redis.publish(`wa:messages:${instanceId}`, JSON.stringify(msg)).catch(() => {})
  } catch (err) {
    console.error(`[chatbot] Error handling message:`, err)
  }
}

// ─── Automations (n8n-like) ───────────────────
interface AutomationAction {
  type: "send_message" | "forward_message" | "send_media" | "webhook"
  instanceId?: string
  messageContent?: string
  mediaUrl?: string
  mediaType?: string
  webhookUrl?: string
}

interface Automation {
  id: string
  tenantId: string
  name: string
  trigger: {
    type: "message_received" | "campaign_completed" | "schedule"
    keyword?: string
    instanceId?: string
    cron?: string
  }
  actions: AutomationAction[]
  isActive: boolean
  createdAt: string
}

const automations = new Map<string, Automation>()

app.get("/automations", async (req: any, reply) => {
  const tenantId = req.headers["x-tenant-id"] || "tenant_default"
  return reply.send(Array.from(automations.values()).filter(a => a.tenantId === tenantId))
})

app.post("/automations", async (req: any, reply) => {
  const tenantId = req.headers["x-tenant-id"] || "tenant_default"
  const { name, trigger, actions, isActive } = req.body || {}
  if (!name || !trigger || !actions?.length) {
    return reply.status(400).send({ error: "Missing fields" })
  }
  const id = nanoid()
  const automation: Automation = {
    id, tenantId, name, trigger, actions,
    isActive: isActive !== false,
    createdAt: new Date().toISOString(),
  }
  automations.set(id, automation)
  return reply.status(201).send(automation)
})

app.delete("/automations/:id", async (req: any, reply) => {
  automations.delete(req.params.id)
  return reply.status(204).send()
})

app.patch("/automations/:id", async (req: any, reply) => {
  const a = automations.get(req.params.id)
  if (!a) return reply.status(404).send({ error: "Not found" })
  Object.assign(a, req.body)
  return reply.send(a)
})

function runAutomation(tenantId: string, triggerType: string, data?: any) {
  try {
    for (const auto of automations.values()) {
      if (!auto.isActive || auto.tenantId !== tenantId || auto.trigger.type !== triggerType) continue
      for (const action of auto.actions) {
        if (action.type === "send_message" && action.instanceId) {
          const conn = connections.get(action.instanceId)
          if (conn && conn.status === "connected" && data?.from) {
            conn.sendMessage(data.from, action.messageContent || "").catch(() => {})
          }
        }
        if (action.type === "webhook" && action.webhookUrl) {
          fetch(action.webhookUrl, { method: "POST", body: JSON.stringify(data), headers: { "Content-Type": "application/json" } }).catch(() => {})
        }
      }
    }
  } catch (err) {
    console.error("[automation] Error:", err)
  }
}

// ─── Messages ────────────────────────────────
app.post("/instances/:instanceId/messages", async (req: any, reply) => {
  const conn = connections.get(req.params.instanceId)
  if (!conn) return reply.status(400).send({ error: "Instance not connected" })
  const { to, content } = req.body
  try {
    const result = await conn.sendMessage(to, content)
    return reply.send({ success: true, key: result?.key })
  } catch (err: any) {
    return reply.status(500).send({ error: err.message })
  }
})

app.post("/instances/:instanceId/messages/media", async (req: any, reply) => {
  const conn = connections.get(req.params.instanceId)
  if (!conn) return reply.status(400).send({ error: "Instance not connected" })
  const { to, type, url, caption, fileName } = req.body
  try {
    const result = await conn.sendMedia(to, type, url, caption, fileName)
    return reply.send({ success: true, key: result?.key })
  } catch (err: any) {
    return reply.status(500).send({ error: err.message })
  }
})

// ─── Dashboard Stats ─────────────────────────
app.get("/dashboard/stats", async (req: any, reply) => {
  const tenantId = req.headers["x-tenant-id"] || "tenant_default"
  const campList = Array.from(campaigns.values()).filter(c => c.tenantId === tenantId)
  const totalSent = campList.reduce((a, c) => a + c.stats.sent, 0)
  const totalFailed = campList.reduce((a, c) => a + c.stats.failed, 0)
  const totalCampaigns = campList.length
  const running = campList.filter(c => c.status === "running").length
  const instList = Array.from(instances.values()).filter(i => i.tenantId === tenantId)
  return reply.send({
    instances: { total: instList.length, connected: instList.filter(i => i.status === "connected").length },
    campaigns: { total: totalCampaigns, running, sent: totalSent, failed: totalFailed },
    chatbotRules: Array.from(chatbotRules.values()).filter(r => r.tenantId === tenantId).length,
    automations: Array.from(automations.values()).filter(a => a.tenantId === tenantId).length,
  })
})

// Broadcast stats to dashboard every 10s
setInterval(() => {
  try {
    for (const [id, t] of tenants) {
      const campList = Array.from(campaigns.values()).filter(c => c.tenantId === id)
      broadcastDashboard(id, {
        type: "stats",
        campaigns: {
          total: campList.length,
          running: campList.filter(c => c.status === "running").length,
          sent: campList.reduce((a, c) => a + c.stats.sent, 0),
          failed: campList.reduce((a, c) => a + c.stats.failed, 0),
        },
      })
    }
  } catch (err) {
    console.error("[stats] Error:", err)
  }
}, 10000)

// ─── WebSocket ───────────────────────────────
setupWebSocket(app)

// ─── Start ──────────────────────────────────
await app.listen({ port, host: "0.0.0.0" })
console.log(`\n  🚀 WA Multi-Session API (dev mode)`)
console.log(`  📡 http://localhost:${port}`)
console.log(`  🔌 ws://localhost:${port}/ws/qr/:id`)
console.log(`  📋 Health: http://localhost:${port}/health\n`)
