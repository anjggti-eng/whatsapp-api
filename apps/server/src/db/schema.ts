import { pgTable, text, timestamp, boolean, integer, jsonb } from "drizzle-orm/pg-core"

export const tenants = pgTable("tenants", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  apiKey: text("api_key").notNull().unique(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
})

export const instances = pgTable("instances", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").references(() => tenants.id).notNull(),
  name: text("name").notNull(),
  number: text("number"),
  status: text("status").default("disconnected").notNull(),
  webhookUrl: text("webhook_url"),
  webhookEnabled: boolean("webhook_enabled").default(false),
  webhookEvents: jsonb("webhook_events").$type<string[]>().default([]),
  fallbackSessionId: text("fallback_session_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
})

export const campaigns = pgTable("campaigns", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id").references(() => tenants.id).notNull(),
  instanceId: text("instance_id").references(() => instances.id).notNull(),
  name: text("name").notNull(),
  messageType: text("message_type").notNull(),
  messageContent: text("message_content").notNull(),
  mediaUrl: text("media_url"),
  status: text("status").default("draft").notNull(),
  totalContacts: integer("total_contacts").default(0),
  sentCount: integer("sent_count").default(0),
  failedCount: integer("failed_count").default(0),
  scheduledAt: timestamp("scheduled_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
})

export const campaignContacts = pgTable("campaign_contacts", {
  id: text("id").primaryKey(),
  campaignId: text("campaign_id").references(() => campaigns.id).notNull(),
  phone: text("phone").notNull(),
  status: text("status").default("pending").notNull(),
  error: text("error"),
  sentAt: timestamp("sent_at"),
})

export const webhookLogs = pgTable("webhook_logs", {
  id: text("id").primaryKey(),
  instanceId: text("instance_id").references(() => instances.id).notNull(),
  event: text("event").notNull(),
  payload: jsonb("payload").notNull(),
  status: text("status").default("pending").notNull(),
  retryCount: integer("retry_count").default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
})
