import amqplib from "amqplib"
import { config } from "../config.js"

const EXCHANGE = "wa"
const CAMPAIGN_QUEUE = "wa.campaigns"
const WEBHOOK_QUEUE = "wa.webhooks"
const DLQ = "wa.dlq"

let channel: amqplib.Channel | null = null

export async function initQueue(): Promise<void> {
  const conn = await amqplib.connect(config.rabbitmq.url)
  channel = await conn.createChannel()

  await channel.assertExchange(EXCHANGE, "topic", { durable: true })

  await channel.assertQueue(CAMPAIGN_QUEUE, {
    durable: true,
    deadLetterExchange: EXCHANGE,
    deadLetterRoutingKey: "dlq",
    arguments: { "x-dead-letter-routing-key": "dlq" },
  })

  await channel.assertQueue(WEBHOOK_QUEUE, {
    durable: true,
    deadLetterExchange: EXCHANGE,
    deadLetterRoutingKey: "dlq",
    arguments: { "x-dead-letter-routing-key": "dlq" },
  })

  await channel.assertQueue(DLQ, { durable: true })

  await channel.bindQueue(CAMPAIGN_QUEUE, EXCHANGE, "campaign.*")
  await channel.bindQueue(WEBHOOK_QUEUE, EXCHANGE, "webhook.*")

  channel.prefetch(5)

  conn.on("close", () => {
    channel = null
    setTimeout(initQueue, 5000)
  })

  console.log("[Queue] Connected to RabbitMQ")
}

function getChannel(): amqplib.Channel {
  if (!channel) throw new Error("Queue not initialized")
  return channel
}

export async function publishCampaign(
  tenantId: string,
  campaignId: string,
  payload: unknown
): Promise<void> {
  const ch = getChannel()
  ch.publish(
    EXCHANGE,
    `campaign.${tenantId}`,
    Buffer.from(JSON.stringify(payload)),
    { persistent: true, messageId: campaignId }
  )
}

export async function publishWebhook(
  tenantId: string,
  webhookId: string,
  payload: unknown
): Promise<void> {
  const ch = getChannel()
  ch.publish(
    EXCHANGE,
    `webhook.${tenantId}`,
    Buffer.from(JSON.stringify(payload)),
    { persistent: true, messageId: webhookId }
  )
}
