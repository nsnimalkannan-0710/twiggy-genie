import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { requireAuth } from './auth/middleware.js';
import { config } from './config.js';
import { asPolicyError } from './errors.js';
import { handleMcpMethodNotAllowed, handleMcpRequest } from './mcp/server.js';
import { authRouter } from './routes/auth.js';
import { chatRouter } from './routes/chat.js';
import { commerceRouter } from './routes/commerce.js';
import { evalRouter } from './routes/eval.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    cors({
      origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(',').map((s) => s.trim()),
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'twiggy-genie-api', mcp: '/mcp' });
  });

  // Auth, eval token contract, and Genie chat agent
  app.use('/api/auth', authRouter);
  app.use('/api/eval', evalRouter);
  app.use('/api/chat', chatRouter);

  // Commerce REST API
  app.use('/api', commerceRouter);

  // Remote Streamable HTTP MCP endpoint (/mcp) with per-user Bearer auth
  app.post('/mcp', requireAuth, (req, res, next) => {
    handleMcpRequest(req, res).catch(next);
  });
  app.get('/mcp', requireAuth, handleMcpMethodNotAllowed);
  app.delete('/mcp', requireAuth, handleMcpMethodNotAllowed);

  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const pe = asPolicyError(err);
    if (pe) {
      res.status(pe.statusCode).json({ error: pe.toJSON() });
      return;
    }
    console.error('Unhandled API error:', err);
    res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
    });
  });

  return app;
}
