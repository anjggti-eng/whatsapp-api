import { db } from "../db/client.js"
import { campaigns, campaignContacts } from "../db/schema.js"
import { publishCampaign } from "./queue.js"
import { eq } from "drizzle-orm"
import { nanoid } from "nanoid"
import type { CampaignJob } from "@wa/types"

export async function createCampaign(input: {
  tenantId: string
  instanceId: string
  name: string
  messageType: string
  messageContent: string
  mediaUrl?: string
  contacts: string[]
  scheduledAt?: string
}): Promise<string> {
  const id = nanoid()

  await db.insert(campaigns).values({
    id,
    tenantId: input.tenantId,
    instanceId: input.instanceId,
    name: input.name,
    messageType: input.messageType,
    messageContent: input.messageContent,
    mediaUrl: input.mediaUrl,
    status: input.scheduledAt ? "scheduled" : "running",
    totalContacts: input.contacts.length,
    scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : null,
  })

  const contactRows = input.contacts.map((phone) => ({
    id: nanoid(),
    campaignId: id,
    phone,
    status: "pending" as const,
  }))

  if (contactRows.length > 0) {
    await db.insert(campaignContacts).values(contactRows)
  }

  if (!input.scheduledAt) {
    const job: CampaignJob = {
      campaignId: id,
      tenantId: input.tenantId,
      instanceId: input.instanceId,
      contacts: input.contacts,
      messageType: input.messageType as any,
      messageContent: input.messageContent,
      mediaUrl: input.mediaUrl,
    }

    await publishCampaign(input.tenantId, id, job)
  }

  return id
}

export async function getCampaign(id: string) {
  const result = await db
    .select()
    .from(campaigns)
    .where(eq(campaigns.id, id))
    .limit(1)
  return result[0] || null
}

export async function listCampaigns(tenantId: string) {
  return db
    .select()
    .from(campaigns)
    .where(eq(campaigns.tenantId, tenantId))
    .orderBy(campaigns.createdAt)
}
