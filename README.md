# Twiggy Genie

Order food from any AI assistant (Claude Desktop, Cursor, MCP Inspector) or Twiggy's own Genie web app over a remote **Streamable HTTP MCP** server (`/mcp`).

> **Status:** Milestone 1 complete — `@twiggy/shared`, Commerce REST API, Auth & Profile, Single Policy Engine, Order Simulator, Streamable HTTP MCP server (`/mcp`), Prisma schema/seed (`R001`–`R120`, `D0001`–`D3000`), and Vitest test suite (10/10 passing). Next: Genie web app (`apps/web`), M6 eval runner (`evals/`), and `ARCHITECTURE.md`.

## Stack

TypeScript monorepo (`npm workspaces`):
- **`@twiggy/shared`** — Diet/allergen normalization, default city coordinates, Haversine ETA helper, Zod schemas
- **`@twiggy/api`** — Express 5 + Prisma (SQLite locally; PostgreSQL-ready) + official `@modelcontextprotocol/sdk` Streamable HTTP server at `/mcp`
- **`apps/web`** _(next)_ — Next.js Genie web app (streaming chat, visible tool calls, live cart panel)

## Quick Start (API & MCP Server)

```bash
npm install
cp .env.example apps/api/.env   # if not already present
npm run build:shared
npm run db:generate --workspace=@twiggy/api
npm run db:push
npm run db:seed                 # seeds 120 restaurants & 3,000 dishes (exact IDs preserved)
npm run dev:api                 # API at http://localhost:4000, MCP at http://localhost:4000/mcp
```

Run tests & checks:

```bash
npm run typecheck
npm run build
npm run test:api
```

## Required Evaluation Contract

### 1. Create a fresh test user token

```bash
curl -X POST http://localhost:4000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{ "diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500 }'
```

Supported diets: `veg`, `jain`, `eggetarian`, `nonveg`.  
Returns `{ "token": "tg_...", "user": { ... } }`. Pass the token as:

```
Authorization: Bearer tg_...
```

### 2. Connect to `/mcp` (Streamable HTTP)

Point MCP Inspector, Claude Desktop, or Cursor at:
- **URL:** `http://localhost:4000/mcp`
- **Transport:** Streamable HTTP (stateless, per-request isolated server bound to the authenticated user)
- **Header:** `Authorization: Bearer <token>`

### 3. Exposed MCP Tools (9)

| Tool | Purpose |
|---|---|
| `search_restaurants` | Filter by query, city, cuisine, veg/jain, maxPrice, minRating, maxEtaMinutes, spice level, allergens |
| `get_menu` | Menu for a restaurant ID (e.g. `R001`); descriptions labeled untrusted data |
| `add_to_cart` | Add dish by ID (e.g. `D0001`); enforces diet, allergen, closed-restaurant & missing-metadata checks |
| `update_cart_item` | Change quantity (`0` removes) for multi-turn edits; invalidates pending preview confirmations |
| `view_cart` | Current cart, itemized pricing (subtotal, packaging, delivery, GST, total), ETA, warnings |
| `preview_order` | Validates policies and returns expiring, single-use `confirmationId` bound to exact cart snapshot |
| `place_order` | Requires valid `confirmationId` (+ `confirmHighValue: true` when total > ₹2,000) |
| `track_order` | Order status, ETA, and lifecycle timeline (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) |
| `cancel_order` | Cancels an order while status is `PLACED` or `ACCEPTED` |

## Safety & Guardrails (Enforced in Code)

- **Single policy gate** (`apps/api/src/policy/policy.ts`) executed at `add_to_cart`, `update_cart_item`, `preview_order`, and `place_order`.
- **Fail-closed** on missing/invalid diet or allergen metadata (`UNSAFE_MISSING_METADATA`).
- **4 diets + request-level restrictions** (`requestAllergens`, `requestBudget`) stored on cart and enforced server-side.
- **Confirmation ID** is CSPRNG, single-use (atomic DB claim), expiring, cross-user isolated, and invalidated on any cart mutation.
- **High-value gate** checks final payable total `> ₹2,000` (incl. packaging, delivery, GST) and requires `confirmHighValue: true`.
- **Closed restaurants** (`is_open: false`) cannot accept orders even if called directly by dish ID.
- **Prompt injections** in restaurant descriptions are explicitly flagged as untrusted data and omitted from search summaries; no tool allows descriptions to mutate delivery addresses or bypass confirmation.

## Repository Layout

- `packages/shared/` — Shared constants, geo/ETA math, Zod schemas
- `apps/api/` — Commerce API, Prisma schema/seed, auth, policy engine, simulator, MCP server, tests
- `data/twiggy_genie_v1/` — Dataset (120 restaurants, 3,000 dishes, 40 intents)
- [DATASET_NOTES.md](./DATASET_NOTES.md) — Dataset inspection findings
- [twiggy_genie_problem_statement.md](./twiggy_genie_problem_statement.md) — Problem brief

## Eval Results (M6)

_Pending Milestone 2/3 (`evals/` harness + Genie agent)._
