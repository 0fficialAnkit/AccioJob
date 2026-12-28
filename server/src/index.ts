import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import { getDb } from './db/schema.js';
import { seedDatabase } from './db/seed.js';
import { apiRouter } from './routes/api.js';
import { handleMcpRequest } from './mcp/mcpServer.js';
import { requireAuth, type AuthenticatedRequest } from './middleware/auth.js';
import { clearSession, runGenieTurn } from './agent/genieAgent.js';
import { viewCart } from './services/commerceService.js';
import { startOrderSimulator } from './services/orderSimulator.js';

export function createApp(options: { startSimulator?: boolean } = {}) {
  const db = getDb();
  seedDatabase(db);

  if (options.startSimulator !== false) {
    startOrderSimulator(db, Number(process.env.ORDER_STEP_MS || 5000));
  }

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'twiggy-genie' });
  });

  // Commerce + Auth + Eval Token API
  app.use('/api', apiRouter);

  // Genie streaming chat endpoint (SSE)
  app.post('/api/chat/stream', requireAuth, async (req: AuthenticatedRequest, res) => {
    const { message, session_id } = req.body as { message?: string; session_id?: string };
    if (!message || typeof message !== 'string') {
      res.status(400).json({ error: 'message is required' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const sid = session_id || req.user!.id;

    try {
      const result = await runGenieTurn(db, req.user!, sid, message, {
        onToolStart: (name, args) => {
          res.write(`event: tool_start\ndata: ${JSON.stringify({ name, args })}\n\n`);
        },
        onToolResult: (trace) => {
          res.write(`event: tool_result\ndata: ${JSON.stringify(trace)}\n\n`);
        },
        onToken: (text) => {
          res.write(`event: token\ndata: ${JSON.stringify({ text })}\n\n`);
        },
      });

      const cart = viewCart(db, req.user!);
      res.write(`event: cart_update\ndata: ${JSON.stringify(cart)}\n\n`);
      res.write(`event: done\ndata: ${JSON.stringify(result)}\n\n`);
    } catch (err) {
      res.write(
        `event: error\ndata: ${JSON.stringify({ error: err instanceof Error ? err.message : 'Chat failed' })}\n\n`
      );
    } finally {
      res.end();
    }
  });

  // Non-streaming chat endpoint (convenient for evals & REST clients)
  app.post('/api/chat', requireAuth, async (req: AuthenticatedRequest, res) => {
    const { message, session_id } = req.body as { message?: string; session_id?: string };
    if (!message || typeof message !== 'string') {
      res.status(400).json({ error: 'message is required' });
      return;
    }
    const sid = session_id || req.user!.id;
    const result = await runGenieTurn(db, req.user!, sid, message);
    const cart = viewCart(db, req.user!);
    res.json({ ...result, cart });
  });

  app.post('/api/chat/reset', requireAuth, (req: AuthenticatedRequest, res) => {
    const { session_id } = req.body as { session_id?: string };
    clearSession(session_id || req.user!.id);
    res.json({ ok: true });
  });

  // Twiggy MCP Server endpoint (Streamable HTTP)
  app.all('/mcp', async (req, res) => {
    try {
      await handleMcpRequest(req, res);
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: { code: -32603, message: err instanceof Error ? err.message : 'MCP internal error' },
          id: null,
        });
      }
    }
  });

  // Serve built React frontend in production if present
  const clientDist = path.resolve(process.cwd(), 'client', 'dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  return app;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  // const port = Number(process.env.PORT || 3001);
  // const app = createApp();
  // app.listen(port, () => {
  //   console.log(`Twiggy Genie server running at http://localhost:${port}`);
  //   console.log(`MCP endpoint available at http://localhost:${port}/mcp`);
  // });
  const port = Number(process.env.PORT || 10000);

const app = createApp();

app.listen(port, "0.0.0.0", () => {
  console.log(`Twiggy Genie running on port ${port}`);
});
}
