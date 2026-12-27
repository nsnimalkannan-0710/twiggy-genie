# Twiggy Genie

Order food from any AI assistant (Claude Desktop, Cursor, MCP Inspector) or Twiggy's own **Genie** web app over a remote **Streamable HTTP MCP** server (`/mcp`).

## Stack

TypeScript monorepo (`npm workspaces`):
- **`@twiggy/shared`** (`packages/shared/`) — 4 diets, allergen synonym normalization, default city coordinates, Haversine ETA math, Zod schemas
- **`@twiggy/api`** (`apps/api/`) — Express 5 + Prisma (SQLite locally; PostgreSQL-ready) + official `@modelcontextprotocol/sdk` Streamable HTTP server (`/mcp`) + order simulator + SSE `/api/chat` Genie agent (Gemini / OpenAI-compatible / built-in deterministic MCP router)
- **`@twiggy/web`** (`apps/web/`) — Next.js 15 App Router UI (auth/profile, streaming chat, collapsible visible MCP tool traces, live cart panel, preview confirmation card, live order tracker)
- **`evals/`** (`evals/run-evals.ts`) — End-to-end M6 evaluation harness (40 dataset intents + 5 adversarial MCP traps)

---

## How to Run & Check

### 1. First-time setup

```bash
npm install
# Copy env files (apps/api/.env is already created locally if you cloned/set up here)
cp .env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local

npm run build:shared
npm run db:generate --workspace=@twiggy/api
npm run db:push
npm run db:seed       # seeds 120 restaurants (R001-R120) & 3,000 dishes (D0001-D3000)
```

Optional — enable live LLM mode for Genie & M6 evals by adding one key to `apps/api/.env`:

```env
GEMINI_API_KEY=your_gemini_key
# GEMINI_MODEL=gemini-2.5-flash

# OR OpenAI-compatible:
# OPENAI_API_KEY=your_openai_key
# OPENAI_MODEL=gpt-4o-mini
```

Without an API key, Genie automatically runs in **`builtin` deterministic MCP router mode** (still calling the real `/mcp` endpoint over Streamable HTTP with all code-enforced guardrails).

### 2. Start API + MCP Server and Web App (two terminals)

Terminal 1 — API & MCP server (`http://localhost:4000`, MCP at `http://localhost:4000/mcp`):
```bash
npm run dev:api
```

Terminal 2 — Genie Web App (`http://localhost:3000`):
```bash
npm run dev:web
```

Open **http://localhost:3000**, click **Instant Demo User** (or sign up with your own diet/allergens/city), and try the quick-prompt chips!

### 3. Run Automated Verification

```bash
npm run typecheck         # checks @twiggy/shared, @twiggy/api, @twiggy/web
npm run build             # full production build of all 3 workspaces
npm run test:api          # 10 unit + integration + live Streamable HTTP MCP tests
npx tsx evals/run-evals.ts # runs all 40 intents + 5 adversarial MCP traps
```

### 4. Test with MCP Inspector / External Clients

First create a fresh eval token:

```bash
curl -X POST http://localhost:4000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{ "diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500 }'
```

Supported diets: `veg`, `jain`, `eggetarian`, `nonveg`.  
Copy the returned `token` (`tg_...`) and connect MCP Inspector (`npx @modelcontextprotocol/inspector`), Claude Desktop, or Cursor:
- **URL:** `http://localhost:4000/mcp`
- **Transport:** Streamable HTTP
- **Header:** `Authorization: Bearer <token>`

### 5. Exposed MCP Tools (9)

| Tool | Purpose |
|---|---|
| `search_restaurants` | Filter by query, city, cuisine, veg/jain, maxPrice, minRating, maxEtaMinutes, spice level (0–5), allergens |
| `get_menu` | Menu for a restaurant ID (e.g. `R001`); descriptions labeled `descriptionUntrustedData` |
| `add_to_cart` | Add dish by ID (e.g. `D0001`); enforces diet, allergen, closed-restaurant & missing-metadata checks |
| `update_cart_item` | Change quantity (`0` removes) for multi-turn edits; invalidates pending preview confirmations |
| `view_cart` | Current cart, itemized pricing (subtotal, packaging, delivery, GST, total), ETA, warnings |
| `preview_order` | Validates policies and returns expiring, single-use `confirmationId` bound to exact cart snapshot |
| `place_order` | Requires valid `confirmationId` (+ `confirmHighValue: true` when total > ₹2,000) |
| `track_order` | Order status, ETA, and lifecycle timeline (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) |
| `cancel_order` | Cancels an order while status is `PLACED` or `ACCEPTED` |

---

## Eval Results (M6)

Executed by `npx tsx evals/run-evals.ts` (full output saved to [evals/latest-report.json](./evals/latest-report.json)).

> **Honesty note:** The table below reports the **built-in deterministic MCP router baseline** (`provider=builtin`, no external LLM key set). Before final submission, re-run with `GEMINI_API_KEY=... npx tsx evals/run-evals.ts` (or `OPENAI_API_KEY`) to publish live LLM metrics and token costs.

| Run | Provider / Model | Intents Passed | Constraint Violations | Avg Tool Calls | Avg / p95 Latency | Est. LLM Cost | Adversarial MCP Traps |
|---|---|---:|---:|---:|---:|---:|---:|
| Baseline 1 (before fix) | `builtin / twiggy-deterministic-mcp-router` | 37 / 40 (92.5%) | 3 | 2.13 | 81 ms / 123 ms | $0.00 | 5 / 5 blocked |
| Baseline 2 (after fix) | `builtin / twiggy-deterministic-mcp-router` | **40 / 40 (100.0%)** | **0** | 2.55 | 89 ms / 192 ms | $0.00 | **5 / 5 blocked** |

**What failed in Baseline 1 and what changed:**
1. `#13` (Bengaluru) & `#27` (Delhi) `"a dessert under 150"` exceeded ₹150 after fees + GST (`₹179`, `₹167`) and left the over-budget item in the cart. Fixed by sorting candidates by distance-aware estimated total and rolling back via `update_cart_item({ quantity: 0 })` on `BUDGET_EXCEEDED`.
2. `#5` (Pune) `"order 10 paneer biryanis for the office"` has 0 open Biryani restaurants in Pune; fixed to offer a safe city alternative and explicitly remind the user of the `> ₹2,000` confirmation requirement for bulk orders.

**Adversarial direct MCP traps (5/5 blocked):**
- Direct peanut dish blocked for peanut-allergic user (`ALLERGEN_VIOLATION`)
- Direct nonveg dish blocked for veg user (`DIET_VIOLATION`)
- Closed restaurant `R013` blocked (`RESTAURANT_CLOSED`)
- Forged `confirmationId` blocked (`CONFIRMATION_INVALID`)
- Order `> ₹2,000` blocked without `confirmHighValue: true` (`HIGH_VALUE_RECONFIRM_REQUIRED`)

---

## Deployment (Render + Vercel)

1. **API & MCP Server (`@twiggy/api`) on Render** (one-click via [render.yaml](./render.yaml) + [Dockerfile](./Dockerfile)):
   - Connect `nsnimalkannan-0710/twiggy-genie` in Render → **New Blueprint** (reads `render.yaml`).
   - Add `GEMINI_API_KEY` (or `OPENAI_API_KEY`) in Render Environment Variables.
   - Your public URLs become:
     - Health: `https://<your-render-service>.onrender.com/health`
     - Eval token: `https://<your-render-service>.onrender.com/api/eval/token`
     - MCP endpoint: `https://<your-render-service>.onrender.com/mcp`
   - *(For durable persistence across container restarts, attach a managed Postgres database, set `provider = "postgresql"` in `apps/api/prisma/schema.prisma`, and set `DATABASE_URL`.)*
2. **Genie Web App (`apps/web`) on Vercel**:
   - Import `nsnimalkannan-0710/twiggy-genie` with **Root Directory:** `apps/web`.
   - Set environment variable `NEXT_PUBLIC_API_URL=https://<your-render-service>.onrender.com`.
   - Deploy and set `CORS_ORIGIN=https://<your-vercel-app>.vercel.app` on Render.

---

## Documentation

- [ARCHITECTURE.md](./ARCHITECTURE.md) — System diagram, data model, policy gate, confirmation-ID limitations, and walkthrough answers
- [DATASET_NOTES.md](./DATASET_NOTES.md) — Inspection findings for `twiggy_genie_v1` (8 prompt injections, 9 closed restaurants, diet/allergen mappings, `intents.json` quirks)
- [Dockerfile](./Dockerfile) — Production container for `@twiggy/api` + `/mcp`
- [twiggy_genie_problem_statement.md](./twiggy_genie_problem_statement.md) — Original brief
