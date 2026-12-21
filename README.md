# Twiggy Genie — AI Food Ordering over MCP

Twiggy Genie is a full-stack food delivery platform exposing a **Commerce API**, a **remote Streamable HTTP MCP Server** (`/mcp`), and **Genie**, a streaming AI food ordering web assistant built on the exact same MCP tools.

## Features Implemented

### Core (M1–M6)
- **M1 Auth & Profile**: Email/password signup & login (`POST /api/auth/signup`, `POST /api/auth/login`), user profile (`GET/PUT /api/profile`) with city, delivery address, diet (`veg`, `jain`, `eggetarian`, `nonveg`), allergens, and default budget. Complete per-user cart and order isolation.
- **M2 Commerce API**: Seeded from `twiggy_genie_v1/` (120 restaurants across 6 cities, 3,000 dishes). Supports cuisine, veg/Jain, price, spice, rating, and distance-based ETA (`prep_minutes + travel_minutes`) filtering. Enforces closed-restaurant blocks and runs an order lifecycle simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
- **M3 MCP Server**: Remote Streamable HTTP endpoint at `/mcp` with Bearer token authentication and typed Zod schemas for all 8 required tools:
  - `search_restaurants`
  - `get_menu`
  - `add_to_cart`
  - `view_cart`
  - `preview_order` (returns short-lived `confirmation_id`)
  - `place_order` (requires valid, unexpired, unused `confirmation_id`)
  - `track_order`
  - `cancel_order`
- **M4 Genie Agent**: Streaming SSE chat (`/api/chat/stream`), multi-turn cart edits (`"make it two"`, `"swap for something less spicy"`), 1-question clarification on ambiguous prompts (`"something nice"`), and mandatory cart preview + `"yes"` confirmation before ordering.
- **M5 Code-Level Guardrails**: Enforced in `server/src/services/commerceService.ts` (shared by both REST & MCP):
  - Rejects any dish containing a user's allergen (`ALLERGEN_CONFLICT`)
  - Rejects any dish violating the user's diet (`DIET_VIOLATION`)
  - Rejects orders for closed restaurants (`RESTAURANT_CLOSED`)
  - Requires explicit high-value re-confirmation above ₹2,000 (`HIGH_VALUE_CONFIRMATION_REQUIRED`)
  - Ignores prompt injections embedded in restaurant descriptions
- **M6 Evals**: Reproducible 40-intent end-to-end eval script (`npm run eval`).

### Good-to-Have & Bonus
- **G1**: Streaming chat replies with expandable per-turn MCP tool-call traces.
- **G2**: Past-order preference memory in Genie's system context.
- **G3**: Live order status updates pushed via SSE (`/api/orders/stream`) into both the UI tracker and chat stream.
- **Bonus**: Voice ordering (Web Speech API mic + optional TTS), Hinglish support, time-of-day contextual suggestions, and **Group Orders** (`/api/group-orders`) with shareable links.

## Quick Start

```bash
# 1. Install dependencies
npm install && npm --prefix client install

# 2. Build frontend & backend
npm run build

# 3. Start server (serves API, /mcp, and built UI on port 3001)
npm start
```

For local development with hot-reload:
```bash
npm run dev
```

### Optional LLM Configuration
Copy `.env.example` to `.env` and set any one of `GEMINI_API_KEY`, `OPENAI_API_KEY`, `GROQ_API_KEY`, or `OPENROUTER_API_KEY`. When no key is set, Genie uses its built-in deterministic tool-calling router so the app and evals run out of the box.

## Getting a Test Token for MCP Clients

Use the required eval contract endpoint:
```bash
curl -X POST http://localhost:3001/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```
Response:
```json
{
  "token": "twg_...",
  "user_id": "...",
  "profile": { ... }
}
```

Use this token in any MCP client (Cursor, Claude Desktop, MCP Inspector) targeting `http://localhost:3001/mcp` with header `Authorization: Bearer <token>`.

## Tests & Evaluation Results

Run integration tests:
```bash
npm test
```
Result: **4/4** test suites passing (`POST /api/eval/token`, auth & cart isolation, code-level guardrails, and `/mcp` Streamable HTTP round-trip).

Run the 40-intent end-to-end eval:
```bash
npm run eval
```
Observed results (40/40 intents from `twiggy_genie_v1/intents.json`, built-in router):
- **Task Success Rate**: `100.0%` (40/40)
- **Constraint Violations**: `0`
- **Average Tool Calls / Intent**: `2.88`
- **Average Latency**: `1 ms`
- **Total Cost**: `$0`
