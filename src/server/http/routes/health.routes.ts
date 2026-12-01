import { Router } from 'express';
import type { HealthResponse } from '@shared/types';
import { aiRouter } from '@server/ai/provider';
import { getDb } from '@server/db/client';
import { getWorkerHeartbeatStatus } from '@server/engine/worker';

export const healthRoutes = Router();

healthRoutes.get('/', (_req, res) => {
  let dbConnected = false;
  try {
    getDb().prepare('SELECT 1').get();
    dbConnected = true;
  } catch (err) {
    console.error('[Health] Database check failed:', err);
    dbConnected = false;
  }

  const worker = getWorkerHeartbeatStatus();
  const healthy = dbConnected && worker.running;

  const body: HealthResponse = {
    status: healthy ? 'ok' : 'degraded',
    service: 'cleardesk-finql',
    version: '1.0.0',
    uptimeSeconds: Math.floor(process.uptime()),
    checks: {
      database: dbConnected ? 'connected' : 'error',
      backgroundWorker: worker.running ? 'running' : 'stalled',
      workerHeartbeatAgeMs: worker.workerHeartbeatAgeMs,
      aiProvider: aiRouter.activeProviderName,
      aiProviderConfigured: aiRouter.isConfigured,
      aiProviderChain: aiRouter.providerChain,
      aiLastAnsweredBy: aiRouter.lastAnsweredBy,
    },
  };

  res.status(healthy ? 200 : 503).json(body);
});
