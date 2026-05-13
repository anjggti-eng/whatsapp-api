import { FastifyInstance } from "fastify"
import { z } from "zod"
import { nanoid } from "nanoid"
import { db } from "../db/client.js"
import { instances } from "../db/schema.js"
import { connectionManager } from "../services/connection.js"
import { eq } from "drizzle-orm"

const createSchema = z.object({
  name: z.string().min(1).max(100),
  webhookUrl: z.string().url().optional(),
  webhookEvents: z.array(z.string()).optional(),
})

const updateSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  webhookUrl: z.string().url().optional(),
  webhookEnabled: z.boolean().optional(),
  webhookEvents: z.array(z.string()).optional(),
})

export async function instanceRoutes(app: FastifyInstance) {
  // Create instance
  app.post("/instances", async (req, reply) => {
    const body = createSchema.parse(req.body)
    const tenantId = req.headers["x-tenant-id"] as string
    if (!tenantId) return reply.status(401).send({ error: "Missing tenant" })

    const id = nanoid()
    await db.insert(instances).values({
      id,
      tenantId,
      name: body.name,
      status: "disconnected",
      webhookUrl: body.webhookUrl,
      webhookEvents: body.webhookEvents || [],
    })

    reply.status(201).send({ id, name: body.name, status: "disconnected" })
  })

  // List instances
  app.get("/instances", async (req, reply) => {
    const tenantId = req.headers["x-tenant-id"] as string
    if (!tenantId) return reply.status(401).send({ error: "Missing tenant" })

    const list = await db
      .select()
      .from(instances)
      .where(eq(instances.tenantId, tenantId))

    reply.send(list)
  })

  // Get instance
  app.get<{ Params: { id: string } }>("/instances/:id", async (req, reply) => {
    const result = await db
      .select()
      .from(instances)
      .where(eq(instances.id, req.params.id))
      .limit(1)

    if (!result[0]) return reply.status(404).send({ error: "Not found" })

    const status = connectionManager.getStatus(req.params.id)
    reply.send({ ...result[0], status: status || result[0].status })
  })

  // Update instance
  app.patch<{ Params: { id: string } }>("/instances/:id", async (req, reply) => {
    const body = updateSchema.parse(req.body)
    const result = await db
      .update(instances)
      .set({ ...body, updatedAt: new Date() })
      .where(eq(instances.id, req.params.id))
      .returning()

    reply.send(result[0])
  })

  // Delete instance
  app.delete<{ Params: { id: string } }>("/instances/:id", async (req, reply) => {
    await connectionManager.stopSession(req.params.id)
    await db.delete(instances).where(eq(instances.id, req.params.id))
    reply.status(204).send()
  })

  // Connect instance
  app.post<{ Params: { id: string } }>("/instances/:id/connect", async (req, reply) => {
    const result = await db
      .select()
      .from(instances)
      .where(eq(instances.id, req.params.id))
      .limit(1)

    if (!result[0]) return reply.status(404).send({ error: "Not found" })

    await connectionManager.startSession(req.params.id, result[0].tenantId)
    reply.send({ status: "connecting" })
  })

  // Disconnect instance
  app.post<{ Params: { id: string } }>("/instances/:id/disconnect", async (req, reply) => {
    await connectionManager.stopSession(req.params.id)
    await db
      .update(instances)
      .set({ status: "disconnected", updatedAt: new Date() })
      .where(eq(instances.id, req.params.id))

    reply.send({ status: "disconnected" })
  })
}
