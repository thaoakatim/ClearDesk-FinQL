import fs from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';
import { apiErrorHandler } from './http/middleware/error-handler';
import { requestContext, type RequestLogSink } from './http/middleware/request-context';
import { apiRouter } from './http/routes';

export interface AppOptions {
  /** Receives one structured line per /api request (default: stdout JSON, silent in tests). */
  logRequest?: RequestLogSink;
}

export function createApp(options: AppOptions = {}): Express {
  const app = express();
  // Exactly one proxy hop in production (Caddy; port 3000 is not published), so req.ip is the
  // client address Caddy saw. Without this every judge shares Caddy's IP in the 250/IP bucket.
  app.set('trust proxy', 1);
  app.use(requestContext(options.logRequest));
  app.use(express.json({ limit: '6mb' }));

  const publicDir = path.resolve(process.cwd(), 'public');
  if (fs.existsSync(publicDir)) {
    app.use(express.static(publicDir));
  }

  app.use('/api', apiRouter);
  app.use(apiErrorHandler);

  const clientDistDir = path.resolve(process.cwd(), 'dist/client');
  if (process.env.NODE_ENV === 'production' && fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get(/^\/(?!api).*/, (_req, res) => {
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  return app;
}
