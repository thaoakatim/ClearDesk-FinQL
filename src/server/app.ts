import fs from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';
import { apiErrorHandler } from './http/middleware/error-handler';
import { apiRouter } from './http/routes';

export function createApp(): Express {
  const app = express();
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
