# Twiggy Genie — AI Food Ordering over MCP

Twiggy Genie is a full-stack food delivery platform exposing a **Commerce API**, a **remote Streamable HTTP MCP Server** (`/mcp`), and **Genie**, a streaming AI food ordering web assistant powered by Google Gemini and built on the exact same MCP tools.

## Live Deployment

| Service | URL |
| --- | --- |
| **Web App (Genie UI)** | https://twiggy-genie-mye4.onrender.com/ |
| **Remote MCP Endpoint** | `https://twiggy-genie-mye4.onrender.com/mcp` |
| **Eval Token Endpoint** | `POST https://twiggy-genie-mye4.onrender.com/api/eval/token` |
| **Health Check** | https://twiggy-genie-mye4.onrender.com/health |

> **Note:** Render's free tier spins down after 15 minutes of inactivity. The first request after idle may take ~30 seconds to wake up.

---

## Features

### Mandatory (M1–M6)
- **M1 Auth & Profile**: Email/password signup & login (`POST /api/auth/signup`, `POST /api/auth/login`), editable profile (`GET/PUT /api/profile`) with city, delivery address, diet (`veg`, `jain`, `eggetarian`, `nonveg`), allergens, and default budget. Complete per-user cart and order isolation.
- **M2 Commerce API**: Seeded from `twiggy_genie_v1/` (**120 restaurants** across 6 cities, **3,000 dishes**). Supports cuisine, veg/Jain, price, spice, rating, and Haversine distance-based ETA (`prep_minutes + travel_minutes`) filters. Blocks closed restaurants (e.g., `R013`) and runs an order lifecycle simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
- **M3 Remote MCP Server**: Streamable HTTP endpoint at `/mcp` with per-user Bearer authentication and Zod-typed schemas for all 8 required tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`). `place_order` requires a valid, unused, unexpired `confirmation_id` from `preview_order`.
- **M4 Genie Agent**: Progressive streaming chat (`/api/chat/stream`), multi-turn edits (`"make it two"`, `"swap for something less spicy"`), 1-question clarification on ambiguous requests (`"something nice"`), and mandatory cart preview + `"yes"` confirmation before placing an order.
- **M5 Code-Level Guardrails**: Enforced in `server/src/services/commerceService.ts` (shared by both REST & MCP):
  - Blocks dishes containing user allergens (`ALLERGEN_CONFLICT`)
  - Blocks dishes violating user diet (`DIET_VIOLATION`)
  - Blocks closed restaurants (`RESTAURANT_CLOSED`)
  - Requires explicit double confirmation for orders above **₹2,000** (`HIGH_VALUE_CONFIRMATION_REQUIRED`)
  - Treats restaurant descriptions strictly as untrusted data to resist prompt injections (e.g., `R007`, `R023`, `R041`)
- **M6 Evals**: Reproducible end-to-end eval harness (`eval/run_eval.ts`) covering all 40 single-turn intents plus 3 multi-turn scenarios.

### Good-to-Have & Bonus
- **G1**: Progressive word-by-word streaming replies with expandable MCP tool-call traces.
- **G2**: Past-order preference memory (`"my usual"` + quick reorder banner).
- **G3**: Live order status updates pushed via SSE (`/api/orders/stream`) into both Orders and Chat.
- **Bonus**: Voice ordering (Web Speech API mic + optional TTS), Hinglish support, shared **Group Orders** (`/?group=GRP-...`) with public restaurant/dish picker, and **live OpenWeatherMap** weather + time-of-day suggestions.

> **Browser Compatibility Tip:** For the best voice ordering experience, we recommend opening the web app in **Google Chrome** (or Microsoft Edge), which provide full native support for browser microphone speech recognition (Web Speech API). Some privacy-focused browsers restrict cloud speech recognition by default.

---

## Run Locally on Your Device

### Prerequisites
- **Node.js 22+** (uses built-in `node:sqlite` — no native C++ DB driver or external Postgres needed)
- `npm`

### 1. Clone & Install
```bash
git clone https://github.com/0fficialAnkit/AccioJob.git
cd AccioJob
npm install && npm --prefix client install
```

### 2. Configure `.env`
Copy the template (`.env` is git-ignored — **never commit `.env`**):
```bash
cp .env.example .env
```
Edit `.env` and add your keys:
```env
PORT=3001
DB_PATH=./twiggy.db
ORDER_STEP_MS=5000

# LLM Provider — Google Gemini (recommended)
GEMINI_API_KEY=your_gemini_api_key_here
LLM_MODEL=gemini-3.5-flash-lite

# Optional alternative LLM providers (only one key is needed)
OPENAI_API_KEY=
GROQ_API_KEY=
OPENROUTER_API_KEY=

# Live Weather API (OpenWeatherMap: https://openweathermap.org/api)
# If blank, falls back cleanly to city defaults.
WEATHER_API_KEY=your_openweathermap_api_key_here
```
> When no LLM key is set, Genie falls back to its built-in deterministic tool-calling router so the app and evals still run out of the box.

### 3. Build & Start
```bash
# Production build (serves UI, REST API, and /mcp on http://localhost:3001)
npm run build
npm start

# Or local development with hot-reload (API :3001 + Vite :5173)
npm run dev
```

---

## How MCP Works

Twiggy Genie exposes a **remote Streamable HTTP MCP server** at `/mcp` powered by the official `@modelcontextprotocol/sdk`. Every request requires a per-user Bearer token (`Authorization: Bearer <token>`), isolating carts, profiles, orders, and guardrails per user.

```text
AI Assistant (Claude / Cursor / MCP Inspector / Genie Web App)
        │  POST /mcp  (Authorization: Bearer twg_...)
        ▼
Twiggy MCP Server  ──►  Shared Commerce & Guardrail Core (SQLite)
```

### Exposed MCP Tools (8)

| Tool | Purpose |
| --- | --- |
| `search_restaurants` | Filter open restaurants by city, cuisine, price, ETA, spice, rating, veg/Jain. |
| `get_menu` | Fetch dishes for a `restaurant_id` (e.g., `R001`) with per-user safety flags & warnings. |
| `add_to_cart` | Add `dish_id` (e.g., `D0001`) to cart; enforces diet, allergen & open-restaurant rules in code. |
| `view_cart` | Inspect items, subtotal, delivery fee, total, and live ETA. |
| `preview_order` | Snapshot cart and return a single-use, 10-min `confirmation_id` (flags total > ₹2,000). |
| `place_order` | Place order **only** with a valid, unused `confirmation_id` (`confirm_high_value: true` if > ₹2,000). |
| `track_order` | Track an order by `order_id` or list recent orders. |
| `cancel_order` | Cancel an order while in `PLACED` or `ACCEPTED` status. |

### 1. Get a Bearer Token (Required Contract)
```bash
curl -X POST https://twiggy-genie-mye4.onrender.com/api/eval/token \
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
*(You can also copy your active token directly from the **MCP Hub** tab in the web app.)*

### 2. Connect from Claude Desktop / Cursor
Add this to your MCP configuration file:
```json
{
  "mcpServers": {
    "twiggy_genie": {
      "url": "https://twiggy-genie-mye4.onrender.com/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_TWG_TOKEN>"
      }
    }
  }
}
```

### 3. Connect from MCP Inspector
```bash
npx @modelcontextprotocol/inspector
```
- **Transport**: Streamable HTTP
- **URL**: `https://twiggy-genie-mye4.onrender.com/mcp`
- **Header**: `Authorization: Bearer <YOUR_TWG_TOKEN>`

---

## How to Test

### Automated Integration Tests
```bash
npm test
```
Verifies (5/5 passing):
1. `POST /api/eval/token` contract & user profile creation
2. Auth signup/login & per-user cart isolation
3. Code-level guardrails (diet violation, closed restaurant, fake/reused `confirmation_id`)
4. `/mcp` Streamable HTTP auth, all 8 tools, and `preview_order → place_order` flow
5. Closed-restaurant visibility (`open_only=false`), public group-order catalog, and SQLite chat session persistence

### End-to-End Evaluation Suite
```bash
# Run all 40 single-turn + 3 multi-turn scenarios with deterministic router
GEMINI_API_KEY="" npm run eval

# Run against live Gemini (limit optional to stay within rate limits)
npm run eval -- --limit=5
```

### Evaluation Results

| Run | Single-Turn | Multi-Turn | Total Success | Violations | Avg Tool Calls | Avg Latency | Cost |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Built-in router | 40 / 40 | 3 / 3 | **100.0%** (43/43) | **0** | 3.09 | 1 ms | $0 |
| Live Gemini (`gemini-3.5-flash-lite`, `--limit=5`) | 5 / 5 | 3 / 3 | **100.0%** (8/8) | **0** | 4.00 | 3,961 ms | $0.005178 |

### Quick Live Guardrail Test (cURL)
```bash
# 1. Create a veg user token
TOKEN=$(curl -s -X POST https://twiggy-genie-mye4.onrender.com/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' \
  | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.token);")

# 2. Try adding nonveg dish D0002 (Chettinad Chicken) via MCP -> blocked with DIET_VIOLATION
curl -s -X POST https://twiggy-genie-mye4.onrender.com/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"add_to_cart","arguments":{"dish_id":"D0002","quantity":1}}}'
```

---

## Deploying Securely on Render

1. Push this repo to a **public GitHub repository** (verify `.env` is NOT committed via `git status`).
2. On [Render](https://render.com), click **New + → Web Service** and connect your repo.
3. Choose **Runtime: `Docker`** (uses the included `Dockerfile` with `node:22-alpine`).
4. In the **Environment** tab, add your secrets (never commit them to Git):
   - `PORT` = `3001`
   - `GEMINI_API_KEY` = your Google Gemini API key
   - `LLM_MODEL` = `gemini-3.5-flash-lite`
   - `WEATHER_API_KEY` = your OpenWeatherMap API key
   - `ORDER_STEP_MS` = `5000`
   - `DB_PATH` = `./twiggy.db` *(or `/data/twiggy.db` if using a Render Persistent Disk)*
5. Click **Create Web Service**. Render injects secrets at runtime only.
