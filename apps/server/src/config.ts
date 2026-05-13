import "dotenv/config"

export const config = {
  env: process.env.NODE_ENV || "development",
  port: parseInt(process.env.PORT || "3000"),
  wsPort: parseInt(process.env.WS_PORT || "3001"),
  apiKey: process.env.API_KEY || "dev-key",

  database: {
    url: process.env.DATABASE_URL || "postgres://wa:wa_secret@localhost:5432/whatsapp",
  },

  redis: {
    url: process.env.REDIS_URL || "redis://localhost:6379/0",
  },

  rabbitmq: {
    url: process.env.RABBITMQ_URL || "amqp://wa:wa_secret@localhost:5672",
  },

  whatsapp: {
    sessionDir: process.env.SESSION_DIR || "./data/sessions",
    reconnectInterval: parseInt(process.env.RECONNECT_INTERVAL_MS || "3000"),
    maxRetries: parseInt(process.env.MAX_RECONNECT_RETRIES || "10"),
  },

  webhook: {
    maxRetries: parseInt(process.env.WEBHOOK_MAX_RETRIES || "5"),
    retryDelay: parseInt(process.env.WEBHOOK_RETRY_DELAY_MS || "10000"),
  },
}
