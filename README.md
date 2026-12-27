# Twiggy Genie

Order food from any AI assistant (Claude Desktop, Cursor, MCP Inspector) or Twiggy's own Genie web app over a remote **Streamable HTTP MCP** server (`/mcp`).

> **Status:** Initial repository setup & dataset analysis complete. Architecture and implementation coming next.

## Planned Stack

TypeScript monorepo:
- **Commerce API & MCP server:** Node.js + Express + official `@modelcontextprotocol/sdk` (Streamable HTTP at `/mcp`)
- **Database:** Prisma (SQLite for local dev / Postgres for production)
- **Web app (Genie):** Next.js (streaming chat, visible tool-call trace, live cart panel)

## Required Evaluation Contract

- **Create test user token:** `POST /api/eval/token`
  ```json
  { "diet": "veg | jain | eggetarian | nonveg", "allergens": [], "city": "...", "budget": 500 }
  ```
  Returns `{ "token": "..." }` usable as the `Authorization: Bearer <token>` header for `/mcp`.
- **MCP endpoint:** `/mcp` (Streamable HTTP, per-user bearer auth)
- **Required MCP tools:** `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order` (plus `update_cart_item` for multi-turn edits)

## Repository Layout

- `twiggy_genie_problem_statement.md` — Problem brief and analysis
- `DATASET_NOTES.md` — Findings from inspecting `twiggy_genie_v1`
- `data/twiggy_genie_v1/` — Extracted dataset (120 restaurants, 3,000 dishes, 40 sample intents)

## Dataset Summary

See [DATASET_NOTES.md](./DATASET_NOTES.md) for full schema checks, the 8 prompt-injected restaurants, the 9 closed restaurants, diet/allergen mappings, and anomalies discovered in `intents.json`.

## Eval Results (M6)

_Pending implementation._
