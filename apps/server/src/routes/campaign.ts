import { FastifyInstance } from "fastify"
import { z } from "zod"
import { createCampaign, getCampaign, listCampaigns } from "../services/campaign.js"

const createSchema = z.object({
  instanceId: z.string().min(1),
  name: z.string().min(1).max(200),
  messageType: z.enum(["text", "image", "document", "audio", "video"]),
  messageContent: z.string().min(1),
  mediaUrl: z.string().url().optional(),
  contacts: z.array(z.string()).min(1).max(10000),
  scheduledAt: z.string().datetime().optional(),
})

export async function campaignRoutes(app: FastifyInstance) {
  // Create campaign
  app.post("/campaigns", async (req, reply) => {
    const tenantId = req.headers["x-tenant-id"] as string
    if (!tenantId) return reply.status(401).send({ error: "Missing tenant" })

    const body = createSchema.parse(req.body)
    const id = await createCampaign({ ...body, tenantId })
    reply.status(201).send({ id })
  })

  // List campaigns
  app.get("/campaigns", async (req, reply) => {
    const tenantId = req.headers["x-tenant-id"] as string
    if (!tenantId) return reply.status(401).send({ error: "Missing tenant" })

    const list = await listCampaigns(tenantId)
    reply.send(list)
  })

  // Get campaign
  app.get<{ Params: { id: string } }>("/campaigns/:id", async (req, reply) => {
    const campaign = await getCampaign(req.params.id)
    if (!campaign) return reply.status(404).send({ error: "Not found" })
    reply.send(campaign)
  })
}
