import { FastifyInstance } from "fastify"
import { z } from "zod"
import { connectionManager } from "../services/connection.js"

const sendSchema = z.object({
  to: z.string().min(1),
  content: z.string().min(1),
})

const sendMediaSchema = z.object({
  to: z.string().min(1),
  type: z.enum(["image", "document", "audio", "video"]),
  url: z.string().url(),
  caption: z.string().optional(),
  fileName: z.string().optional(),
})

export async function messageRoutes(app: FastifyInstance) {
  // Send text message
  app.post<{ Params: { instanceId: string } }>(
    "/instances/:instanceId/messages",
    async (req, reply) => {
      const body = sendSchema.parse(req.body)
      const conn = connectionManager.getSession(req.params.instanceId)

      if (!conn) {
        return reply.status(400).send({ error: "Instance not connected" })
      }

      try {
        const result = await conn.sendMessage(body.to, body.content)
        reply.send({ success: true, key: result?.key })
      } catch (err: any) {
        reply.status(500).send({ error: err.message })
      }
    }
  )

  // Send media message
  app.post<{ Params: { instanceId: string } }>(
    "/instances/:instanceId/messages/media",
    async (req, reply) => {
      const body = sendMediaSchema.parse(req.body)
      const conn = connectionManager.getSession(req.params.instanceId)

      if (!conn) {
        return reply.status(400).send({ error: "Instance not connected" })
      }

      try {
        const result = await conn.sendMedia(
          body.to,
          body.type,
          body.url,
          body.caption,
          body.fileName
        )
        reply.send({ success: true, key: result?.key })
      } catch (err: any) {
        reply.status(500).send({ error: err.message })
      }
    }
  )
}
