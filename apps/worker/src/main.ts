import amqplib from "amqplib"
import Redis from "ioredis"
import postgres from "postgres"
import { drizzle } from "drizzle-orm/postgres-js"
import pino from "pino"
import { WhatsAppConnection } from "@wa/whatsapp"
import * as schema from "../../server/src/db/schema.js"
import type { CampaignJob, WebhookJob } from "@wa/types"

const logger = pino({ name: "wa:worker" })

const RABBITMQ_URL = process.env.RABBITMQ_URL || "amqp://wa:wa_secret@rabbitmq:5672"
const REDIS_URL = process.env.REDIS_URL || "redis://redis:6379/0"
const DATABASE_URL = process.env.DATABASE_URL || "postgres://wa:wa_secret@postgres:5432/whatsapp"

const queryClient = postgres(DATABASE_URL, { max: 10 })
const db = drizzle(queryClient, { schema })
const redis = new Redis(REDIS_URL)

// Cache local de conexões ativas no worker
const connections = new Map<string, WhatsAppConnection>()

async function getConnection(instanceId: string, tenantId: string): Promise<WhatsAppConnection> {
  let conn = connections.get(instanceId)
  if (!conn) {
    conn = new WhatsAppConnection({
      sessionId: instanceId,
      tenantId,
      redis,
      reconnectInterval: 3000,
      maxRetries: 3,
      onEvent: () => {},
      onMessage: () => {},
    })
    connections.set(instanceId, conn)
    await conn.connect()
  }
  return conn
}

async function processCampaign(job: CampaignJob): Promise<void> {
  logger.info(`Processing campaign ${job.campaignId} (${job.contacts.length} contacts)`)

  const conn = await getConnection(job.instanceId, job.tenantId)
  let sent = 0
  let failed = 0

  for (const phone of job.contacts) {
    try {
      await conn.sendMessage(phone, job.messageContent)
      sent++
      logger.debug(`Sent to ${phone}`)
    } catch (err: any) {
      failed++
      logger.error(`Failed to send to ${phone}: ${err.message}`)
    }

    // Delay entre mensagens (anti-ban)
    await new Promise((r) => setTimeout(r, 1000 + Math.random() * 2000))
  }

  logger.info(`Campaign ${job.campaignId}: ${sent} sent, ${failed} failed`)
}

async function processWebhook(job: WebhookJob): Promise<void> {
  logger.info(`Delivering webhook ${job.webhookId} to ${job.url}`)

  try {
    const response = await fetch(job.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(job.payload),
      signal: AbortSignal.timeout(10000),
    })

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`)
    }

    logger.info(`Webhook ${job.webhookId} delivered successfully`)
  } catch (err: any) {
    logger.error(`Webhook ${job.webhookId} failed: ${err.message}`)

    if (job.retryCount < job.maxRetries) {
      const delay = Math.min(10000 * Math.pow(2, job.retryCount), 120000)
      logger.info(`Scheduling retry ${job.retryCount + 1} in ${delay}ms`)

      setTimeout(async () => {
        const ch = await getChannel()
        ch.sendToQueue(
          "wa.webhooks",
          Buffer.from(
            JSON.stringify({ ...job, retryCount: job.retryCount + 1 })
          ),
          { persistent: true }
        )
      }, delay)
    } else {
      logger.error(`Webhook ${job.webhookId} exhausted retries, moving to DLQ`)
    }
  }
}

let channel: amqplib.Channel | null = null

async function getChannel(): Promise<amqplib.Channel> {
  if (channel) return channel
  const conn = await amqplib.connect(RABBITMQ_URL)
  channel = await conn.createChannel()
  channel.prefetch(5)
  return channel
}

async function main() {
  logger.info("Starting worker...")

  const ch = await getChannel()

  await ch.assertQueue("wa.campaigns", { durable: true })
  await ch.assertQueue("wa.webhooks", { durable: true })

  // Consume campaigns
  ch.consume("wa.campaigns", async (msg) => {
    if (!msg) return
    try {
      const job: CampaignJob = JSON.parse(msg.content.toString())
      await processCampaign(job)
      ch.ack(msg)
    } catch (err: any) {
      logger.error(`Campaign processing error: ${err.message}`)
      ch.nack(msg, false, true)
    }
  })

  // Consume webhooks
  ch.consume("wa.webhooks", async (msg) => {
    if (!msg) return
    try {
      const job: WebhookJob = JSON.parse(msg.content.toString())
      await processWebhook(job)
      ch.ack(msg)
    } catch (err: any) {
      logger.error(`Webhook processing error: ${err.message}`)
      ch.nack(msg, false, true)
    }
  })

  logger.info("Worker ready, waiting for messages...")
}

main().catch((err) => {
  logger.error(err)
  process.exit(1)
})
