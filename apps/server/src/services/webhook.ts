import { db } from "../db/client.js"
import { webhookLogs } from "../db/schema.js"
import { publishWebhook } from "./queue.js"
import type { WebhookPayload, WebhookJob } from "@wa/types"
import { eq } from "drizzle-orm"
import { nanoid } from "nanoid"
import { config } from "../config.js"

export async function triggerWebhook(
  instanceId: string,
  tenantId: string,
  url: string,
  event: WebhookPayload["event"],
  data: Record<string, unknown>
): Promise<void> {
  const payload: WebhookPayload = {
    event,
    instanceId,
    tenantId,
    data,
    timestamp: new Date().toISOString(),
  }

  const logId = nanoid()
  await db.insert(webhookLogs).values({
    id: logId,
    instanceId,
    event,
    payload: payload as any,
    status: "queued",
  })

  const job: WebhookJob = {
    webhookId: logId,
    tenantId,
    instanceId,
    url,
    payload,
    retryCount: 0,
    maxRetries: config.webhook.maxRetries,
  }

  await publishWebhook(tenantId, logId, job)
}

export async function updateWebhookStatus(
  webhookId: string,
  status: string
): Promise<void> {
  await db
    .update(webhookLogs)
    .set({ status } as any)
    .where(eq(webhookLogs.id, webhookId))
}
