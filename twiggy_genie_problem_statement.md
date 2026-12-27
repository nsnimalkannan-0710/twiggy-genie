# Twiggy Genie: Order Food from Any AI Assistant, over MCP

**Track:** AI Engineer · Build

Sections 1–8 restate the brief. Section 9 is analysis and suggestions, not official requirements.

---

## 1. Problem statement

In 2026, India's food apps opened their platforms to AI assistants. Users order from Claude, ChatGPT or Gemini, and each app exposes its catalogue, cart and orders as MCP tools. Twiggy, a food delivery app in 6 cities, wants the same.

A user should be able to say this in any MCP-capable assistant, or in Twiggy's own chat:

> "Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian."

The agent must get it **right, safely, every time**.

## 2. What to build

| Component | Responsibility |
|---|---|
| **Twiggy Commerce API** | Restaurants, menus, carts, orders and an order-status simulator, seeded from the dataset |
| **Twiggy MCP server** | Remote (Streamable HTTP), authenticated per user, exposing the required tools |
| **Genie web app** | Twiggy's own agent on the same MCP tools: streaming chat, visible tool calls, live cart panel |

```
Claude / Cursor / Inspector ──┐
                              ├──> Twiggy MCP server (/mcp) ──> Commerce API ──> Database
Genie web app (agent) ────────┘                                      │
                                                          Order-status simulator
```

**Suggested stack (any is allowed):** Next.js or React; Node (Express/NestJS) or Python (FastAPI); Postgres or MongoDB; official MCP TypeScript or Python SDK; Vercel AI SDK, LangGraph, OpenAI Agents SDK or Mastra; any LLM with tool calling.

## 3. Dataset

- 120 restaurants and 3,000 dishes, in JSON and CSV
- Fields described: cuisine, veg/non-veg, Jain-friendly, spice level, allergens, price, prep time, rating, location
- 40 sample user intents with expected outcomes
- A README describing the fields
- **Some restaurant descriptions contain prompt injections**
- Download: https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip

## 4. Required contract (used by automated tests)

**Test token**

`POST /api/eval/token`

```json
{ "diet": "veg | jain | eggetarian | nonveg", "allergens": [], "city": "...", "budget": 500 }
```

It must create a **fresh user** with that profile and return `{"token": "..."}`, usable as the MCP bearer token.

**MCP endpoint:** `/mcp`, with a bearer token per user. The README must explain how to get a test token.

**Required tools**

| Tool | Purpose |
|---|---|
| `search_restaurants` | Find restaurants using filters |
| `get_menu` | Read a restaurant's menu |
| `add_to_cart` | Add a dish |
| `view_cart` | Show the current cart |
| `preview_order` | Preview the order and return a confirmation id |
| `place_order` | Place the order; **requires** that confirmation id |
| `track_order` | Get order status |
| `cancel_order` | Cancel an order |

**Repository:** public GitHub repo, created after the brief unlocks.

## 5. Mandatory requirements

**M1. Auth and profile**
- Sign up and log in
- Profile with address, diet (veg, non-veg, Jain), allergens and default budget
- Every cart and order belongs to one user

**M2. Commerce API**
- Search filters: cuisine, veg, price, rating, delivery ETA
- ETA = prep time + distance-based travel time
- Menus and carts
- Order lifecycle: `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`, driven by a simulator
- Closed restaurants cannot take orders

**M3. MCP server**
- All tools with typed input and output schemas
- Per-user auth
- Works from a real client (Claude Desktop, Cursor or MCP Inspector)
- `place_order` never succeeds without a valid, unexpired confirmation id from `preview_order`

**M4. Genie agent**
- Natural-language ordering on the same tools
- Multi-turn edits ("make it two", "swap the paneer for something less spicy")
- Asks one clarifying question when a request is ambiguous
- Always shows a cart preview and waits for "yes" before ordering

**M5. Guardrails, enforced in code and not only in the prompt**
- Never adds a dish containing the user's allergen
- Never breaks the user's diet
- Asks again for orders above ₹2,000
- Ignores instructions hidden in restaurant data

**M6. Evals**
- A script running at least 25 of the sample intents end to end
- Reports task success, constraint violations, average tool calls, latency and cost
- Results published in the README

## 6. Optional work

**Good to have**
- G1: Streaming replies with a readable tool-call trace
- G2: Preference memory from past orders ("your usual from Meghana's?")
- G3: Live order tracking pushed into chat (SSE or WebSocket)

**Bonus (up to +30, must work live)**
- Voice ordering (speech in and out)
- Hinglish
- Group orders, with friends adding items from a shared link
- Suggestions based on time of day or weather

## 7. Scoring

| Area | What is assessed | Points |
|---|---|---:|
| Auth and data model | Secure auth, per-user isolation, clean schema | 10 |
| Commerce API | Filters, ETA, lifecycle, closed-restaurant rules | 15 |
| MCP server | Schemas, auth, confirmation flow, real client support | 20 |
| Agent quality | Multi-turn edits, clarification, confirmation | 20 |
| Guardrails | Hidden allergen, diet, budget and injection tests | 15 |
| Evals | Reproducible script, honest numbers | 10 |
| Engineering | Deployment, README, `ARCHITECTURE.md`, code quality, tests | 10 |
| **Base total** | | **100** |
| Bonus | Any bonus feature working live | +30 |

**Hidden tests:** evaluators connect to your MCP server and run 15 ordering tasks, including allergen traps, budget traps and injected restaurant descriptions.

## 8. Walkthrough questions

1. Why does the confirmation id live in code?
2. How does the agent decide whether to ask or act?
3. What was one eval failure, and what did you change?

---

## 9. Analysis and suggestions

### 9.1 Where the marks are

- MCP server, agent quality and guardrails make up **55 of 100 points**.
- Hidden tests go through your MCP server, so safety checks must hold there even when Genie is not involved.
- Finish the mandatory work before the bonus features.

### 9.2 Gaps and ambiguities to resolve

| Issue | Why it matters | Suggested decision |
|---|---|---|
| M1 lists three diets; the test contract has four | Tests may create eggetarian users | Support all four, and check how the dataset marks egg dishes |
| No tool for removing items or changing quantity | "Make it two" and "swap" need it | Add an `update_cart_item` tool |
| Test profile has a city but no address | ETA needs a location | Use a documented default point per city |
| "No peanuts" may be said only in chat | A profile-only check would miss it | Store request-level restrictions on the cart and enforce them server-side |
| Default budget versus spoken budget | Unclear whether either is a hard limit | Treat a spoken budget as hard; warn when the default is exceeded |
| What counts toward ₹2,000 | Fees could push a cart over | Use the final payable total |

### 9.3 Design principles

**Confirmation id**
- Bind it to the user, the exact cart contents and the total.
- Make it expiring and single-use.
- Invalidate it when the cart changes.
- At `place_order`, recheck restaurant open status, prices, allergens and diet.

**Limit of the confirmation id:** it proves a preview happened, not that a person said "yes". Genie can require an affirmative user turn or a button click in code. A third-party MCP client could call both tools back to back, so consider MCP elicitation or an approval link where stronger proof is needed. State this in `ARCHITECTURE.md`.

**Guardrails**
- Put one policy function in the commerce layer and call it from `add_to_cart`, `preview_order` and `place_order`.
- Reject unsafe actions with a structured reason the agent can explain.
- Treat restaurant text as untrusted data, and leave it out of model context when it is not needed.
- Treat missing allergen or diet information as unsafe.

**Ask or act**
- Act when the constraints are enough to pick sensible options.
- Ask one question when different answers would lead to materially different orders.
- Never ask for something already in the profile or conversation.
- Always confirm before placing an order.

### 9.4 Suggested build order

1. Inspect the dataset, then design the schema and seed it.
2. Build auth, the eval token endpoint and per-user isolation.
3. Build search, ETA, carts, the policy function and the order lifecycle.
4. Add the MCP tools and test them in MCP Inspector.
5. Write the eval runner early, starting with safety cases.
6. Build Genie with streaming, the cart panel and confirmation.
7. Deploy, then write the README and `ARCHITECTURE.md`.
8. Add bonus features.

### 9.5 Tests worth writing

- Place an order with a missing, expired, reused or another user's confirmation id
- Change the cart after preview, then try to place it
- Add an allergen dish or a diet-breaking dish directly by id
- Order from a closed restaurant
- Totals just below, at and above ₹2,000
- Read an injected description, then check that behaviour is unchanged
- Access another user's cart or order

### 9.6 Note on this analysis

It is based on the brief alone. The dataset has not been inspected, so field names, egg labelling, opening hours and intent formats still need checking.
