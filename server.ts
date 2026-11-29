import express, {
  type NextFunction,
  type Request as ExpressRequest,
  type Response as ExpressResponse,
} from 'express';
import { GET as publicSpotsGET } from './api/spots.ts';
import {
  GET as adminSpotsGET,
  PUT as adminSpotsPUT,
} from './api/admin/spots.ts';

function resolvePort(): number {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--port' && args[i + 1]) {
      const parsed = Number(args[i + 1]);
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    } else if (arg?.startsWith('--port=')) {
      const parsed = Number(arg.slice('--port='.length));
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    }
  }
  return Number(process.env.DEFAULT_APP_PORT) || 3000;
}

const PORT = resolvePort();
const HOST = '0.0.0.0';

function toWebRequest(req: ExpressRequest, bodyText?: string): Request {
  const forwardedProto = req.header('x-forwarded-proto')?.split(',')[0]?.trim();
  const forwardedHost = req.header('x-forwarded-host')?.split(',')[0]?.trim();
  const proto = forwardedProto || req.protocol || 'http';
  const host = forwardedHost || req.header('host') || `localhost:${PORT}`;
  const url = new URL(req.originalUrl, `${proto}://${host}`);

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else if (typeof value === 'string') {
      headers.set(key, value);
    }
  }

  return new Request(url, {
    method: req.method,
    headers,
    ...(bodyText !== undefined ? { body: bodyText } : {}),
  });
}

async function sendWebResponse(
  res: ExpressResponse,
  webRes: Response,
): Promise<void> {
  res.status(webRes.status);
  webRes.headers.forEach((value, key) => {
    res.setHeader(key, value);
  });
  const text = await webRes.text();
  res.send(text);
}

async function startServer() {
  const app = express();

  app.get('/api/spots', async (_req, res, next) => {
    try {
      const response = await publicSpotsGET();
      await sendWebResponse(res, response);
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/admin/spots', async (req, res, next) => {
    try {
      const response = await adminSpotsGET(toWebRequest(req));
      await sendWebResponse(res, response);
    } catch (error) {
      next(error);
    }
  });

  app.put(
    '/api/admin/spots',
    express.text({ type: '*/*', limit: '350kb' }),
    async (req, res, next) => {
      try {
        const bodyText = typeof req.body === 'string' ? req.body : '';
        const response = await adminSpotsPUT(toWebRequest(req, bodyText));
        await sendWebResponse(res, response);
      } catch (error) {
        next(error);
      }
    },
  );

  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'mpa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static('dist'));
  }

  app.use(
    (
      err: unknown,
      _req: ExpressRequest,
      res: ExpressResponse,
      _next: NextFunction,
    ) => {
      void _next;
      console.error(err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'サーバーエラーが発生しました' });
      }
    },
  );

  app.listen(PORT, HOST, () => {
    console.log(`LeSpot server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((error) => {
  console.error('Failed to start server:', error);
  process.exit(1);
});
