import { Router } from 'express';
import { attachSessionContext } from '../middleware/session-context';
import { actorRoutes } from './actor.routes';
import { auditRoutes } from './audit.routes';
import { copilotRoutes } from './copilot.routes';
import { handoffRoutes } from './handoff.routes';
import { healthRoutes } from './health.routes';
import { sandboxRoutes } from './sandbox.routes';
import { ticketsRoutes } from './tickets.routes';
import { visionRoutes } from './vision.routes';

export const apiRouter = Router();

// Public & token-resolved routes (do not require X-Demo-Session)
apiRouter.use('/health', healthRoutes);
apiRouter.use('/handoff', handoffRoutes);

// Session-isolated Workspace APIs
apiRouter.use(attachSessionContext);
apiRouter.use(ticketsRoutes);
apiRouter.use(auditRoutes);
apiRouter.use(actorRoutes);
apiRouter.use(copilotRoutes);
apiRouter.use(sandboxRoutes);
apiRouter.use(visionRoutes);
