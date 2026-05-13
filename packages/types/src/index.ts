// ─── Instance ────────────────────────────
export type InstanceStatus = "connecting" | "qr" | "connected" | "disconnected" | "error"

export interface Instance {
  id: string
  tenantId: string
  name: string
  number?: string
  status: InstanceStatus
  qrCode?: string
  fallbackSessionId?: string
  webhookUrl?: string
  webhookEnabled: boolean
  webhookEvents: WebhookEvent[]
  createdAt: string
  updatedAt: string
}

export interface CreateInstanceInput {
  name: string
  webhookUrl?: string
  webhookEvents?: WebhookEvent[]
}

export interface UpdateInstanceInput {
  name?: string
  webhookUrl?: string
  webhookEvents?: WebhookEvent[]
  webhookEnabled?: boolean
}

// ─── Message ──────────────────────────────
export type MessageType = "text" | "image" | "document" | "audio" | "video" | "button" | "list" | "template"

export interface SendMessageInput {
  instanceId: string
  to: string
  type: MessageType
  content: string
  mediaUrl?: string
  caption?: string
  fileName?: string
}

// ─── Campaign ─────────────────────────────
export type CampaignStatus = "draft" | "scheduled" | "running" | "paused" | "completed" | "cancelled"

export interface Campaign {
  id: string
  tenantId: string
  name: string
  instanceId: string
  messageType: MessageType
  messageContent: string
  mediaUrl?: string
  status: CampaignStatus
  totalContacts: number
  sentCount: number
  failedCount: number
  scheduledAt?: string
  createdAt: string
}

export interface CreateCampaignInput {
  name: string
  instanceId: string
  messageType: MessageType
  messageContent: string
  mediaUrl?: string
  contacts: string[]
  scheduledAt?: string
}

// ─── Webhook ──────────────────────────────
export type WebhookEvent = "message" | "ack" | "presence" | "connection" | "call"

export interface WebhookPayload {
  event: WebhookEvent
  instanceId: string
  tenantId: string
  data: Record<string, unknown>
  timestamp: string
}

// ─── Queue ────────────────────────────────
export interface CampaignJob {
  campaignId: string
  tenantId: string
  instanceId: string
  contacts: string[]
  messageType: MessageType
  messageContent: string
  mediaUrl?: string
}

export interface WebhookJob {
  webhookId: string
  tenantId: string
  instanceId: string
  url: string
  payload: WebhookPayload
  retryCount: number
  maxRetries: number
}

// ─── Events ───────────────────────────────
export interface ConnectionEvent {
  instanceId: string
  tenantId: string
  status: InstanceStatus
  qrCode?: string
  error?: string
}

export interface MessageEvent {
  instanceId: string
  tenantId: string
  from: string
  body: string
  messageType: string
  timestamp: number
}
