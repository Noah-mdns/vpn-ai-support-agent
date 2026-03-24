# VPN AI Support Agent (MVP)

Minimal executable scaffold for a workflow agent that:

1. checks region
2. checks node
3. checks app version
4. infers root causes
5. proposes solutions

## Run

```bash
npm install
npm run dev
```

## Security (API key + rate limit)

- **`GET /health`** — no authentication (for probes).
- **`/v1/*`** — protected when **`API_KEY`** is set in the environment:
  - Send **`Authorization: Bearer <API_KEY>`** or **`X-API-Key: <API_KEY>`**.
  - If **`API_KEY` is unset**, `/v1` stays open for local dev (the server prints a one-time warning).
- **Rate limiting** on `/v1/*` (default **100 requests per 15 minutes** per IP):
  - `RATE_LIMIT_MAX` — max requests per window
  - `RATE_LIMIT_WINDOW_MS` — window length in ms
- **Reverse proxy**: set **`TRUST_PROXY=1`** so the rate limiter sees the real client IP.

See `.env.example` for variable names.

## Offline data files

The agent reads diagnostics data from `data/`:

- `data/regions.csv`
- `data/nodes.csv`
- `data/versions.csv`
- `data/rules.json`

You can edit these files directly to simulate different environments.

Session persistence uses SQLite at `data/sessions.db` (auto-created on startup).

### Reflect (low-confidence loop)

Configured in `data/rules.json` under **`reflect`**:

- **`low_confidence_threshold`** — if the top root cause is below this (or the only cause is *Insufficient evidence*), the agent enters **`reflect`**.
- **`max_reflect_retries`** — how many times to **re-run `collect_evidence`** (reloads offline data on retry and may pick an alternate node) before asking the user for more details.

The diagnosis report may include **`reflectRetriesUsed`** and `stateTrace` will show **`reflect`** when this logic runs.

## Admin UI (simple)

- Open **`http://localhost:3000/admin`** or **`http://localhost:3000/admin.html`** (same page).
- If you use **`npm start`** / `node dist/index.js`, run **`npm run build`** after pulling changes so `dist/` includes the fix. Prefer **`npm run dev`** locally.
- Static files are served **without** API key; **`/v1/*` still requires `API_KEY`** when set — paste the key in the page and click “保存到浏览器”.

### 管理页验证

1. **启动**（端口以终端为准，默认 `3000`）  
   ```bash
   npm run dev
   ```  
   若服务端设置了 `API_KEY`，需带密钥启动，例如：  
   `API_KEY=你的密钥 npm run dev`  
   终端应出现：`vpn-ai-agent listening on :<PORT>` 与 `[admin] ... adminHtmlExists=true`。

2. **打开页面**  
   浏览器访问 **`http://localhost:<PORT>/admin`**（与终端端口一致）。

3. **配置密钥（可选）**  
   仅当服务端启用了 `API_KEY` 时：在页面填写与服务器一致的 **API Key**（或 `Bearer <密钥>`），点击 **「保存到浏览器」**，否则列表/诊断接口会返回 401。

4. **走通一条工单**  
   - 在 **「新建诊断」** 填写 `ticketId`（如 `T-TEST-1`）、**反馈内容**；可选填 `appVersion` / `os` / `regionHint`。  
   - 点击 **「提交诊断」** → 右侧应出现 JSON，内含 `report`（含 `status`、`rootCauses` 等）。  
   - 点击 **「刷新列表」** → 左侧表格应出现对应 `ticketId`，状态列与 `lastReport.status` 一致。  
   - 点击该行 → 详情区 JSON 与列表一致。  
   - （可选）在 **「补充信息」** 填写追加内容 → **「提交并重新诊断」** → 详情更新。

5. **命令行抽查（可选）**  
   ```bash
   curl -s http://localhost:<PORT>/health
   # 若启用 API_KEY：
   curl -s -H "Authorization: Bearer <API_KEY>" "http://localhost:<PORT>/v1/diagnose?page=1&pageSize=5"
   ```  
   `health` 返回 `ok: true`；列表返回 `ok: true` 且含 `items` 即与页面「刷新列表」一致。

**预期结果**：页面能加载；提交诊断后右侧有报告；刷新列表能看到工单；点选行详情正确。若某步失败，先核对端口、是否需 API Key、终端是否为本服务。

#### Troubleshooting: `Cannot GET /admin`

The route is registered in code; if you still see this in the browser, the request is usually **not hitting this app**.

1. **Another process is using port 3000** (an old Node server, another tool, etc.).  
   - macOS: `lsof -iTCP:3000 -sTCP:LISTEN` — quit that PID or pick another port:  
     `PORT=3001 npm run dev`  
   - Then open **`http://localhost:3001/admin`** (match the port in the terminal log).
2. **Restart after `git pull`**: run `npm run build` if you use `npm start`, then start again.
3. **Confirm it’s this server**: start the app and check the console line  
   `[admin] publicDir=... adminHtmlExists=true`  
   Then `curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:<PORT>/admin` — expect **`200`**.

## API

### Health

`GET /health`

### Diagnose

`POST /v1/diagnose`

Example body:

```json
{
  "ticketId": "T-1001",
  "feedbackText": "香港节点经常超时，连接很慢",
  "appVersion": "3.7.1",
  "os": "macOS 14.6",
  "regionHint": "HK"
}
```

When critical fields are missing (`appVersion`, `os`, region signal), the agent enters `ask_user` state and returns:

- `status: "need_more_info"`
- `missingInfo`
- `clarifyingQuestions`

### Reload offline dataset

`POST /v1/diagnose/reload-data`

Use this endpoint after editing files in `data/` to force refresh in-memory cache.

### Continue a ticket (reply)

`POST /v1/diagnose/:ticketId/reply`

Use this when the first response returned `need_more_info`. The server merges reply fields into previous input and reruns diagnosis.

Example body:

```json
{
  "appVersion": "3.7.1",
  "os": "macOS 14.6",
  "regionHint": "HK",
  "feedbackText": "主要是晚上会超时"
}
```

### Query a ticket

`GET /v1/diagnose/:ticketId`

Returns:

- original merged input for this ticket
- latest diagnosis report (if any)
- last updated timestamp

### List tickets

`GET /v1/diagnose?page=1&pageSize=20`

Returns paginated ticket list ordered by latest update time (desc).

## Quick demo (verify)

Terminal 1 — start the API:

```bash
npm run dev
```

Terminal 2 — run through the flow (default port `3000`).

If you set `API_KEY` (recommended for anything exposed), add auth to every `/v1` call, e.g.  
`-H "Authorization: Bearer $API_KEY"` (or `X-API-Key: $API_KEY`).

```bash
# 1) Health
curl -s http://localhost:3000/health | jq .

# 2) Create a ticket (saves session + last report to SQLite)
curl -s -X POST http://localhost:3000/v1/diagnose \
  -H "Content-Type: application/json" \
  -d '{"ticketId":"T-DEMO-1","feedbackText":"香港节点超时","appVersion":"3.7.1","os":"macOS 14.6","regionHint":"HK"}' | jq .

# 3) List tickets (newest first)
curl -s "http://localhost:3000/v1/diagnose?page=1&pageSize=20" | jq .

# 4) Get one ticket
curl -s http://localhost:3000/v1/diagnose/T-DEMO-1 | jq .

# 5) (Optional) Reload offline CSV/JSON without restart
curl -s -X POST http://localhost:3000/v1/diagnose/reload-data | jq .
```

Expected: step **2** returns `ok: true` and a `report`; step **3** includes `T-DEMO-1` in `items` with `lastReport` and `total` ≥ 1.

With `API_KEY` set, step **2** without the Bearer header should return **401**.

## Project structure

- `public/admin.html`: simple ticket list / detail / reply UI
- `src/index.ts`: HTTP entry (Express)
- `src/middleware/apiKey.ts`: optional API key guard for `/v1`
- `src/middleware/rateLimit.ts`: rate limit for `/v1`
- `src/core/agent.ts`: state-machine-driven diagnosis loop
- `src/core/offlineData.ts`: CSV/JSON loader + validation
- `src/core/sessions.ts`: SQLite-backed ticket session store
- `src/core/tools.ts`: region/node/version tool adapters (offline-data backed)
- `src/core/types.ts`: domain types and report schema
- `src/api/schema.ts`: input validation (Zod)
