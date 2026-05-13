import { FastifyInstance } from "fastify"

export async function webhookRoutes(app: FastifyInstance) {
  // Recebe confirmação de entrega do worker
  app.post("/webhooks/callback", async (req, reply) => {
    const { webhookId, status } = req.body as any
    console.log(`[Webhook] Callback: ${webhookId} -> ${status}`)
    reply.send({ ok: true })
  })
}
