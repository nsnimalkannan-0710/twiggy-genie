import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../auth/middleware.js';
import { detectAgentProvider, runGenieTurn } from '../agent/genie.js';
import { config } from '../config.js';
import { viewCart } from '../services/commerce.js';

const ChatRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().min(1).max(2000),
      }),
    )
    .min(1)
    .max(40),
  pendingConfirmationId: z.string().nullable().optional(),
  confirmHighValue: z.boolean().optional(),
});

export const chatRouter = Router();

function getLoopbackMcpUrl(req: AuthenticatedRequest): string {
  // Always use the local listening socket inside the same Node process so
  // deployed reverse proxies (Render/Railway/Fly/Cloud Run) never break loopback.
  const localPort = req.socket.localPort || config.port;
  return `http://127.0.0.1:${localPort}/mcp`;
}

chatRouter.get('/status', (_req, res) => {
  res.json(detectAgentProvider());
});

chatRouter.post('/', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = ChatRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', details: parsed.error.flatten() } });
    return;
  }

  const wantsStream = req.headers.accept?.includes('text/event-stream');
  const mcpUrl = getLoopbackMcpUrl(req);

  if (!wantsStream) {
    try {
      const result = await runGenieTurn({
        user: req.user!,
        bearerToken: req.bearerToken!,
        mcpUrl,
        messages: parsed.data.messages,
        pendingConfirmationId: parsed.data.pendingConfirmationId,
        confirmHighValue: parsed.data.confirmHighValue,
      });
      const cart = await viewCart(req.user!);
      res.json({ ...result, cart });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Agent error';
      res.status(500).json({ error: { code: 'AGENT_ERROR', message } });
    }
    return;
  }

  // Server-Sent Events streaming reply with live tool-call trace
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendEvent = (event: string, data: unknown) => {
    if (!res.writableEnded) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
  };

  try {
    const result = await runGenieTurn({
      user: req.user!,
      bearerToken: req.bearerToken!,
      mcpUrl,
      messages: parsed.data.messages,
      pendingConfirmationId: parsed.data.pendingConfirmationId,
      confirmHighValue: parsed.data.confirmHighValue,
      callbacks: {
        onMode: (provider, model) => sendEvent('mode', { provider, model }),
        onToolCall: (id, name, args) => sendEvent('tool_call', { id, name, args }),
        onToolResult: (trace) => sendEvent('tool_result', trace),
        onPreview: (preview) => sendEvent('preview', preview),
        onToken: (text) => sendEvent('token', { text }),
      },
    });
    const cart = await viewCart(req.user!);
    sendEvent('cart', cart);
    sendEvent('done', {
      provider: result.provider,
      model: result.model,
      latencyMs: result.latencyMs,
      usage: result.usage,
      toolCount: result.toolTraces.length,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Agent execution failed';
    sendEvent('error', { code: 'AGENT_ERROR', message });
  } finally {
    res.end();
  }
});
