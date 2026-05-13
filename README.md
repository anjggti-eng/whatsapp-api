<p align="center">
  <img src="https://img.shields.io/badge/node.js-20%2B-339933?logo=node.js" alt="Node">
  <img src="https://img.shields.io/badge/license-MIT-blue" alt="License">
  <img src="https://img.shields.io/badge/PRs-welcome-brightgreen" alt="PRs">
  <img src="https://img.shields.io/github/stars/anjggti-eng/whatsapp-api?style=social" alt="Stars">
</p>

<h1 align="center">WA Multi-Session API</h1>
<p align="center">
  <strong>API universal para múltiplas sessões WhatsApp</strong><br>
  Baileys · Fastify · Redis · RabbitMQ · PostgreSQL · WebSocket
</p>

<p align="center">
  <a href="#arquitetura">Arquitetura</a> •
  <a href="#funcionalidades">Funcionalidades</a> •
  <a href="#quick-start">Quick Start</a> •
  <a href="#deploy">Deploy</a> •
  <a href="#api">API</a> •
  <a href="#métricas">Métricas</a>
</p>

---

## Arquitetura

```mermaid
flowchart TB
    subgraph Clients["Clientes"]
        WS[WebSocket Browser]
        HTTP[HTTP Client]
    end

    subgraph API["API Layer"]
        Fastify[Fastify Server :3000]
        WSrv[WebSocket<br/>/ws/qr /ws/messages /ws/dashboard]
        Swagger[Swagger /docs]
    end

    subgraph Services["Service Layer"]
        CM[Connection Manager]
        CS[Campaign Service]
        WH[Webhook Service]
        CB[Chatbot Engine]
        Auto[Automation Engine]
    end

    subgraph Queue["Message Queue"]
        RMQ[RabbitMQ]
    end

    subgraph Storage["Storage"]
        PG[(PostgreSQL)]
        RD[(Redis)]
    end

    subgraph Workers["Background Workers"]
        W1[Campaign Worker]
        W2[Webhook Worker]
    end

    subgraph Monitor["Monitoring"]
        Prom[Prometheus]
        Graf[Grafana]
        Kuma[Kuma Uptime]
    end

    Clients -->|HTTP REST| Fastify
    Clients -->|WebSocket| WSrv
    Fastify --> CM
    Fastify --> CS
    Fastify --> WH
    Fastify --> CB
    Fastify --> Auto
    CM --> RD
    CM -->|Baileys| WA[WhatsApp Servers]
    CS --> RMQ
    RMQ --> W1
    RMQ --> W2
    W1 -->|sendMessage| WA
    W2 -->|webhook| WH
    WH -->|POST| Customer[Customer Webhook]
    CB -->|auto-reply| WA
    Auto -->|trigger actions| WA
    WSrv --> RD
    Fastify --> Prom
    Prom --> Graf
    Kuma --> Fastify
```

### Fluxo de Conexão

```mermaid
sequenceDiagram
    participant C as Client
    participant API as API
    participant B as Baileys
    participant R as Redis
    participant WS as WebSocket

    C->>API: POST /instances/:id/connect
    API->>B: new WhatsAppConnection()
    B->>R: load auth credentials
    R-->>B: credentials (or null)
    B->>B: generate QR code
    B-->>API: qr event
    API-->>WS: broadcast QR
    WS-->>C: { type: "qr", qrCode: "..." }
    C->>B: scan QR (via phone)
    B->>R: save credentials
    B-->>API: connected event
    API-->>WS: { type: "connection", status: "connected" }
    WS-->>C: connected
```

### Fluxo de Campanha

```mermaid
sequenceDiagram
    participant C as Client
    participant API as API
    participant RMQ as RabbitMQ
    participant W as Worker
    participant WA as WhatsApp

    C->>API: POST /campaigns
    API->>API: create campaign record
    API->>RMQ: publish campaign job
    RMQ-->>W: consume job
    loop Each Contact
        W->>W: anti-ban delay (1-3s)
        W->>WA: sendMessage
        WA-->>W: delivery receipt
        W->>API: update campaign progress
    end
    W->>C: campaign completed notification
```

---

## Funcionalidades

| Funcionalidade | Descrição |
|---|---|
| **Multi-sessão** | Gerencie N números WhatsApp por tenant com isolamento total |
| **QR Code ao vivo** | Streaming do QR via WebSocket para conectar instantaneamente |
| **Anti-ban** | Reconnect progressivo, delays inteligentes, rate limiting (20 msg/min) |
| **Campanhas** | Envio em massa com filas RabbitMQ, agendamento e cancelamento |
| **Chatbot** | Regras automáticas de resposta por palavra-chave (exato/contém/começa com) |
| **Automações (n8n-like)** | Triggers `message_received` e `campaign_completed` com ações de envio e webhook |
| **Webhooks** | Eventos de mensagem, status e conexão com retry automático |
| **Fallback Session** | Instância reserva que assume automaticamente quando a principal falha |
| **Multi-tenant** | Isolamento completo por API Key e Tenant ID |
| **Dashboard realtime** | Status de todas instâncias, progresso de campanhas e métricas via WebSocket |
| **Agendamento** | Programe campanhas para data/hora específica |
| **Upload de mídia** | Imagens, vídeos, áudios e documentos para campanhas |
| **Métricas** | Prometheus + Grafana para monitoramento |
| **Status Page** | Uptime Kuma integrado |

---

## Stack

| Componente | Tecnologia |
|---|---|
| Runtime | Node.js 20+ |
| Framework | Fastify 4.x |
| WhatsApp Library | Baileys (WhiskeySockets) |
| Banco Principal | PostgreSQL 16 + Drizzle ORM |
| Cache / Auth State | Redis 7 |
| Message Queue | RabbitMQ 3.13 |
| Real-time | WebSocket (fastify-websocket) |
| Type Safety | TypeScript 5 |
| Container | Docker + Docker Compose |
| CI/CD | GitHub Actions |
| Métricas | Prometheus + Grafana |
| Monitoramento | Kuma Uptime |
| Orquestração | Coolify / Portainer |

---

## Quick Start

### Pré-requisitos

- Docker e Docker Compose v2
- Git
- Domínio (opcional para testes locais)

### 1. Clone

```bash
git clone https://github.com/anjggti-eng/whatsapp-api.git
cd whatsapp-api
```

### 2. Configure

```bash
cp .env.example .env
# Edite as variáveis conforme necessário
```

### 3. Suba a infraestrutura

```bash
docker compose up -d
```

Isso inicia: PostgreSQL, Redis, RabbitMQ, API, Worker e (opcionalmente) Prometheus/Grafana/Kuma.

### 4. Acesse

| Serviço | URL | Credenciais |
|---|---|---|
| API | `http://localhost:3000` | - |
| Dashboard | `http://localhost:3000` | API Key: `dev-key` |
| RabbitMQ | `http://localhost:15672` | `wa` / `wa_secret` |
| Grafana | `http://localhost:4000` | admin / admin |
| Kuma | `http://localhost:3001` | - |

---

## Deploy

### Coolify

1. Crie um projeto no Coolify
2. Adicione um serviço **Docker Compose** (single file)
3. Cole o conteúdo do `docker-compose.yml`
4. Configure as variáveis de ambiente
5. Aponte seu domínio para o serviço `api` (porta 3000)

### Portainer

1. Adicione uma Stack com o conteúdo do `docker-compose.yml`
2. Configure as variáveis de ambiente no formato `.env`
3. Deploy

### Domínio Próprio

```text
wa.seudominio.com → api:3000
status.seudominio.com → uptime-kuma:3001
grafana.seudominio.com → grafana:3000
```

Configure os registros DNS apontando para o IP do seu servidor e adicione os domínios no Coolify/Portainer com SSL automático (Traefik/Caddy).

### Variáveis de Ambiente

| Variável | Descrição | Padrão |
|---|---|---|
| `NODE_ENV` | Ambiente | `production` |
| `PORT` | Porta da API | `3000` |
| `DATABASE_URL` | PostgreSQL | `postgres://wa:wa_secret@postgres:5432/wa` |
| `REDIS_URL` | Redis | `redis://redis:6379/0` |
| `RABBITMQ_URL` | RabbitMQ | `amqp://wa:wa_secret@rabbitmq:5672` |
| `API_KEY` | Chave padrão | `wa_api_key` |
| `COOLIFY_WEBHOOK` | Webhook do Coolify | - |

---

## API

### Autenticação

Todas as requisições exigem os headers:

```http
x-api-key: wa_api_key
x-tenant-id: tenant_default
```

### Instâncias

```http
POST /instances
Content-Type: application/json

{ "name": "Meu WhatsApp" }
```

```http
POST /instances/:id/connect
# QR Code enviado via WebSocket

GET /instances
GET /instances/:id
POST /instances/:id/disconnect
DELETE /instances/:id
PATCH /instances/:id
```

### Mensagens

```http
POST /instances/:instanceId/messages
Content-Type: application/json

{ "to": "5511999999999", "content": "Olá!" }
```

```http
POST /instances/:instanceId/messages/media
Content-Type: application/json

{
  "to": "5511999999999",
  "type": "image",
  "url": "http://localhost:3000/uploads/abc.jpg",
  "caption": "Olá!"
}
```

### Campanhas

```http
POST /campaigns
Content-Type: application/json

{
  "instanceId": "abc123",
  "name": "Promoção Black Friday",
  "messageType": "text",
  "messageContent": "Oferta imperdível!",
  "contacts": ["5511999999991", "5511999999992"],
  "scheduledAt": "2026-06-01T10:00:00Z"
}
```

### Chatbot (Regras)

```http
POST /chatbot-rules
Content-Type: application/json

{
  "instanceId": "abc123",
  "name": "Atendimento Humano",
  "keyword": "falar com atendente",
  "matchType": "contains",
  "responseType": "text",
  "responseContent": "Você será atendido em breve."
}

GET /chatbot-rules
PATCH /chatbot-rules/:id
DELETE /chatbot-rules/:id
```

### Automações

```http
POST /automations
Content-Type: application/json

{
  "name": "Responder ao receber mensagem",
  "trigger": { "type": "message_received" },
  "actions": [
    { "type": "send_message", "messageContent": "Obrigado pelo contato!" }
  ]
}

GET /automations
PATCH /automations/:id
DELETE /automations/:id
```

### Upload

```http
POST /upload
Content-Type: multipart/form-data

file: @imagem.jpg
```

### Dashboard

```http
GET /dashboard/stats
x-api-key: wa_api_key
```

### WebSocket

| Endpoint | Descrição |
|---|---|
| `/ws/qr/:instanceId` | Streaming do QR Code em tempo real |
| `/ws/messages/:instanceId` | Mensagens recebidas ao vivo |
| `/ws/dashboard/:tenantId` | Status, campanhas e métricas em tempo real |

---

## Screenshots

| Dashboard | QR Code | Campanhas |
|---|---|---|
| ![Dashboard](https://via.placeholder.com/400x250/1f2937/ffffff?text=Dashboard+Realtime) | ![QR](https://via.placeholder.com/400x250/1f2937/ffffff?text=QR+Code+Stream) | ![Campaigns](https://via.placeholder.com/400x250/1f2937/ffffff?text=Campaigns) |
| Status das instâncias e métricas | Conexão via QR Code | Envio em massa e progresso |

| Chatbot | Automações | Grafana |
|---|---|---|
| ![Chatbot](https://via.placeholder.com/400x250/1f2937/ffffff?text=Chatbot+Rules) | ![Automations](https://via.placeholder.com/400x250/1f2937/ffffff?text=Automations) | ![Grafana](https://via.placeholder.com/400x250/1f2937/ffffff?text=Grafana+Metrics) |
| Regras de auto-resposta | Triggers e ações | Métricas e alertas |

---

## Métricas

### Prometheus

O servidor expõe métricas em `GET /metrics`. Configure o `docker-compose.yml` para ativar o Prometheus:

```bash
docker compose up -d prometheus grafana
```

### Grafana

Acesse `http://localhost:4000` (admin/admin) e importe dashboards para visualizar:

- Conexões ativas por instância
- Mensagens enviadas por minuto
- Taxa de erro e sucesso
- Latência das chamadas API
- Status dos workers

### Alertas

Configure alertas no Grafana para:

- Instância desconectada por mais de 5 minutos
- Taxa de falha de envio acima de 10%
- RabbitMQ com fila crescente
- Redis fora do ar

---

## Status Page

O projeto inclui **Uptime Kuma** para monitoramento de uptime.

### Ativar

Descomente o serviço `kuma` no `docker-compose.yml`:

```yaml
kuma:
  image: louislam/uptime-kuma:latest
  ports:
    - "3001:3001"
  volumes:
    - kuma_data:/app/data
```

### Configurar

1. Acesse `http://status.seudominio.com`
2. Crie uma conta de administrador
3. Adicione monitors para:
   - `GET http://wa.seudominio.com/health`
   - RabbitMQ, Redis, PostgreSQL
4. Configure notificações (email, Telegram, webhook)

---

## CI/CD

O workflow do GitHub Actions (`.github/workflows/ci-cd.yml`):

1. **Lint/Typecheck**: Verifica tipos no monorepo
2. **Build**: Compila packages
3. **Docker**: Publica imagens no GHCR
4. **Deploy**: Aciona webhook do Coolify

Para configurar:

1. Crie um webhook no Coolify
2. Adicione o secret no GitHub:

```bash
gh secret set COOLIFY_WEBHOOK --repo anjggti-eng/whatsapp-api
```

---

## Estrutura do Projeto

```
whatsapp-api/
├── apps/
│   ├── server/              # API HTTP + WebSocket + Dashboard
│   │   ├── src/
│   │   │   ├── routes/      # Fastify route handlers
│   │   │   ├── services/    # Connection, Campaign, Webhook
│   │   │   ├── ws/          # WebSocket (QR, messages, dashboard)
│   │   │   ├── db/          # Drizzle schema + client
│   │   │   ├── dev.ts       # Dev entrypoint (in-memory)
│   │   │   └── main.ts      # Production entrypoint
│   │   └── public/          # Frontend HTML/CSS/JS
│   └── worker/              # Background jobs
│       └── src/             # Campaign + webhook consumers
├── packages/
│   ├── types/               # Tipos compartilhados (TypeScript)
│   └── whatsapp/            # Baileys connection + auth manager
├── docker/
│   ├── api.Dockerfile       # API container
│   └── worker.Dockerfile    # Worker container
├── infra/
│   └── prometheus.yml       # Prometheus scrape config
├── scripts/
│   └── seed.sql             # Initial database seed
├── docker-compose.yml       # Full infrastructure
└── .github/workflows/       # CI/CD pipelines
```

---

## Desenvolvimento Local

Sem Docker, usando modo dev (in-memory):

```bash
# Inicie o Redis (obrigatório)
redis-server

# Instale dependências
npm install

# Inicie o servidor dev
npm run dev -w @wa/server
```

Acesse `http://localhost:3000` com API Key `dev-key`.

---

## Licença

MIT © 2026 [anjggti-eng](https://github.com/anjggti-eng)
