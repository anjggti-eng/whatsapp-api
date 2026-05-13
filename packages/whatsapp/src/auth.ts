import Redis from "ioredis"
import type { AuthenticationState, SignalKeyStore } from "@whiskeysockets/baileys"
import { BufferJSON, initAuthCreds } from "@whiskeysockets/baileys"

const KEY_STORE_PREFIX = "wa:auth:keys:"
const CREDS_KEY_PREFIX = "wa:auth:creds:"

export class RedisAuthState {
  private redis: Redis
  private sessionId: string

  constructor(redis: Redis, sessionId: string) {
    this.redis = redis
    this.sessionId = sessionId
  }

  private credsKey(): string {
    return `${CREDS_KEY_PREFIX}${this.sessionId}`
  }

  private keyStoreKey(id: string): string {
    return `${KEY_STORE_PREFIX}${this.sessionId}:${id}`
  }

  async getState(): Promise<AuthenticationState> {
    const credsData = await this.redis.get(this.credsKey())
    const creds = credsData ? JSON.parse(credsData, BufferJSON.reviver) : initAuthCreds()

    const keys: SignalKeyStore = {
      get: async (type, ids) => {
        const data = await this.redis.mget(
          ...ids.map((id) => this.keyStoreKey(`${type}-${id}`))
        )
        return data.map((d) => (d ? JSON.parse(d, BufferJSON.reviver) : undefined))
      },
      set: async (data) => {
        const pipeline = this.redis.pipeline()
        for (const [key, value] of Object.entries(data)) {
          if (value) {
            pipeline.set(
              this.keyStoreKey(key),
              JSON.stringify(value, BufferJSON.replacer)
            )
          }
        }
        // TTL de 30 dias
        pipeline.expire(this.credsKey(), 60 * 60 * 24 * 30)
        await pipeline.exec()
      },
    }

    return { creds, keys }
  }

  async setState(state: AuthenticationState): Promise<void> {
    await this.redis.set(
      this.credsKey(),
      JSON.stringify(state.creds, BufferJSON.replacer),
      "EX",
      60 * 60 * 24 * 30
    )
  }

  async removeState(): Promise<void> {
    const keys = await this.redis.keys(`${KEY_STORE_PREFIX}${this.sessionId}:*`)
    if (keys.length > 0) {
      await this.redis.del(...keys)
    }
    await this.redis.del(this.credsKey())
  }
}
