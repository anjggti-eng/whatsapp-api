# WhatsApp Multi-Session API

API universal para gerenciamento de múltiplas sessões WhatsApp com suporte a automações, campanhas, webhooks e chatbot.

> **Status do Projeto:** Em produção  
> **Demo:** [https://wa.seudominio.com](https://wa.seudominio.com)  
> **Status Page:** [https://status.seudominio.com](https://status.seudominio.com)  
> **Documentação:** [https://wa.seudominio.com/docs](https://wa.seudominio.com/docs)

---

## Arquitetura

```
┌─────────────────────────────────────────────────────────────────────┐
│                          CLIENTES (HTTP/WS)                         │
└──────────┬────────────────────┬──────────────────┬─────────────────┘
           │                    │                  │
           ▼                    ▼                  ▼
┌─────────────────────┐ ┌──────────────┐ ┌──────────────────┐
│   API (Fastify)     │ │ WebSocket    │ │   Dashboard      │
│   :3000             │ │ :3000/ws/*   │ │   Realtime       │
│   REST + Swagger    │ │ QR/Messages  │ │   WS Stream      │
└──────┬──────────────┘ └──────┬───────┘ └──────────────────┘
       │                       │
       ▼                       ▼
┌─────────────────────────────────────────────────────────────────────┐
│                        SERVICE LAYER                                │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────────────┐  │
│  │ Connection   │  │  Campaign    │  │  Webhook                 │  │
│  │ Manager      │  │  Service     │  │  Service                 │  │
│  └──────┬───────┘  └──────┬───────┘  └────────┬─────────────────┘  │
└─────────┼─────────────────┼───────────────────┼────────────────────┘
          │                 │                   │
          ▼                 ▼                   ▼
┌─────────────────────────────────────────────────────────────────────┐
│                        INFRAESTRUTURA                               │
│  ┌─────────┐  ┌──────────┐  ┌───────────┐  ┌────────────────────┐  │
│  │ Redis   │  │ RabbitMQ │  │PostgreSQL │  │ Prometheus/Grafana │  │
│  │ Auth/QR │  │ Filas    │  │ Dados     │  │ Métricas           │  │
│  └─────────┘  └──────────┘  └───────────┘  └────────────────────┘  │
└─────────────────────────────────────────────────────────────────────┘
```

### Fluxo de Conexão WhatsApp

```
Cliente                    API                   Baileys              Redis
  │                        │                      │                   │
  │  POST /connect         │                      │                   │
  │───────────────────────►│                      │                   │
  │                        │  Nova instância      │                   │
  │                        │──────────────────────►                   │
  │                        │                      │                   │
  │                        │                      │ Carrega auth      │
  │                        │                      │──────────────────►│
  │                        │                      │◄──────────────────│
  │                        │                      │                   │
  │                        │    QR Code gerado     │                   │
  │  WS /ws/qr/:id ◄──────│◄─────────────────────│                   │
  │                        │                      │                   │
  │     Escaneia QR        │                      │                   │
  │──────────────────────────────────────────────►│                   │
  │                        │                      │                   │
  │                        │                      │ Salva creds       │
  │                        │                      │──────────────────►│
  │                        │                      │                   │
  │  WS: connected ◄──────│◄─────────────────────│                   │
  │                        │                      │                   │
```

### Fluxo de Campanha

```
Cliente                   API               RabbitMQ            Worker
  │                        │                   │                  │
  │  POST /campaigns       │                   │                  │
  │───────────────────────►│                   │                  │
  │                        │                   │                  │
  │                        │ Publish campaign  │                  │
  │                        │──────────────────►│                  │
  │                        │                   │  Consume         │
  │                        │                   │─────────────────►│
  │                        │                   │                  │
  │                        │                   │    Envia msg     │
  │                        │                   │    (com delay)   │
  │                        │                   │    ──────► WA    │
  │                        │                   │                  │
  │  Campaign progress ◄───│◄─ WS Dashboard ──│◄─── Redis Pub    │
  │                        │                   │                  │
```

---

## Stack

| Componente | Tecnologia |
|---|---|
| Runtime | Node.js 20+ |
| Framework API | Fastify |
| WhatsApp | Baileys (WhiskeySockets) |
| Banco | PostgreSQL 16 + Drizzle ORM |
| Cache/Auth | Redis 7 |
| Filas | RabbitMQ 3.13 |
| Real-time | WebSocket |
| Métricas | Prometheus + Grafana |
| Orquestração | Docker Compose |
| Deploy | Coolify / Portainer |
| Monitoria | Kuma Uptime |

---

## Funcionalidades

- **Multi-sessão**: Gerencie N números WhatsApp por tenant
- **QR Code ao vivo**: WebSocket streaming do QR para conexão
- **Anti-ban**: Reconnect progressivo, delays entre mensagens, rate limiting
- **Campanhas**: Envio em massa com filas e agendamento
- **Webhooks**: Eventos de mensagem, status, conexão com retry automático
- **Fallback Session**: Número reserva que assume quando o principal cai
- **Multi-empresa**: Isolamento total por tenant (API Key)
- **Dashboard realtime**: Acompanhe status de todas conexões via WS
- **Swagger**: Documentação OpenAPI automática em /docs

---

## Quick Start

### Pré-requisitos

- Docker e Docker Compose
- Domínio configurado (ou use localhost para testes)

### 1. Clone

```bash
git clone https://github.com/seu-org/whatsapp-api.git
cd whatsapp-api
```

### 2. Configure

```bash
cp .env.example .env
# Edite .env com suas credenciais
```

### 3. Suba a infra

```bash
docker compose up -d
```

### 4. Acesse

| Serviço | URL |
|---|---|
| API | `http://localhost:3000` |
| Swagger | `http://localhost:3000/docs` |
| RabbitMQ | `http://localhost:15672` (wa:wa_secret) |

---

## API

### Autenticação

Todas as requisições exigem o header:

```
x-api-key: seu-api-key
x-tenant-id: tenant_default
```

### Endpoints Principais

#### Instâncias

```http
POST /instances
Content-Type: application/json

{ "name": "Meu WhatsApp" }

# Response 201
{ "id": "abc123", "name": "Meu WhatsApp", "status": "disconnected" }
```

```http
POST /instances/:id/connect
# Inicia conexão, QR enviado via WebSocket
```

```http
POST /instances/:id/disconnect
```

#### Mensagens

```http
POST /instances/:instanceId/messages
Content-Type: application/json

{ "to": "5511999999999", "content": "Olá!" }
```

#### Campanhas

```http
POST /campaigns
Content-Type: application/json

{
  "instanceId": "abc123",
  "name": "Black Friday",
  "messageType": "text",
  "messageContent": "Promoção imperdível!",
  "contacts": ["5511999999991", "5511999999992"]
}
```

### WebSocket

| Endpoint | Descrição |
|---|---|
| `/ws/qr/:instanceId` | Stream do QR Code para conexão |
| `/ws/messages/:instanceId` | Mensagens recebidas em tempo real |
| `/ws/dashboard/:tenantId` | Status de todas instâncias |

---

## Deploy no Coolify

1. No Coolify, crie um novo **Project** e adicione um **Service**
2. Selecione **Docker Compose** (single file)
3. Cole o conteúdo do `docker-compose.yml`
4. Configure as variáveis de ambiente
5. Aponte seu domínio para o serviço `api` (porta 3000)

**Domínio próprio:**
```
wa.seudominio.com → api:3000
status.seudominio.com → uptime-kuma:3001
```

---

## Screenshots

> *Adicione screenshots aqui após o deploy:*
>
> - Dashboard de instâncias conectadas
> - QR Code streaming no frontend
> - Gráficos de campanhas no Grafana
> - Página de status com uptime

---

## Métricas (Prometheus + Grafana)

Para habilitar métricas, descomente os serviços `prometheus` e `grafana` no `docker-compose.yml`:

```yaml
prometheus:
  image: prom/prometheus:latest
  volumes:
    - ./infra/prometheus.yml:/etc/prometheus/prometheus.yml

grafana:
  image: grafana/grafana:latest
  environment:
    - GF_AUTH_ANONYMOUS_ENABLED=true
  ports:
    - "4000:3000"
```

Endpoint de métricas: `GET /metrics`

---

## CI/CD

O projeto inclui GitHub Actions workflow que:

1. **Lint/Typecheck**: Verifica tipos em todo o monorepo
2. **Build**: Compila todos os packages
3. **Docker**: Publica imagens no GHCR
4. **Deploy**: Aciona webhook do Coolify

Para configurar:

1. Faça push para `main`
2. Configure o secret `COOLIFY_DEPLOY_WEBHOOK` no GitHub

---

## Estrutura do Projeto

```
whatsapp-api/
├── apps/
│   ├── server/          # API HTTP + WebSocket
│   │   └── src/
│   │       ├── routes/  # Fastify routes
│   │       ├── services/# Business logic
│   │       ├── ws/      # WebSocket handlers
│   │       └── db/      # Schema + client
│   └── worker/          # Background jobs
│       └── src/         # Campaign + webhook consumers
├── packages/
│   ├── types/           # Tipos compartilhados
│   └── whatsapp/        # Baileys connection manager
├── docker/              # Dockerfiles
├── scripts/             # Seed SQL
└── docker-compose.yml   # Infra completa
```

---

## License

MIT
