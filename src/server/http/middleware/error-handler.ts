import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { CrossSessionReferenceError } from '@server/db/repositories/workflow.repo';
import { WorkflowError } from '@server/engine/workflow-error';
import { FinQLError } from '@server/finql/lexer';
import { getRequestId, redactRequestPath } from './request-context';

/** body-parser / http-errors client errors (malformed JSON, payload too large) carry a 4xx `status`. */
function clientHttpStatus(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const status = (err as { status?: unknown; statusCode?: unknown }).status ?? (err as { statusCode?: unknown }).statusCode;
  return typeof status === 'number' && status >= 400 && status < 500 ? status : null;
}

export function apiErrorHandler(err: unknown, req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) {
    next(err);
    return;
  }
  const requestId = getRequestId(res);

  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'ERR_VALIDATION',
        message: 'Invalid request payload',
        details: err.flatten(),
      },
    });
    return;
  }

  if (err instanceof FinQLError) {
    res.status(400).json({
      error: {
        code: err.code,
        message: err.message,
      },
    });
    return;
  }

  if (err instanceof WorkflowError) {
    res.status(err.status).json({
      error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) },
    });
    return;
  }

  if (err instanceof CrossSessionReferenceError) {
    res.status(404).json({ error: { code: err.code, message: 'Resource not found in this session' } });
    return;
  }

  const clientStatus = clientHttpStatus(err);
  if (clientStatus !== null) {
    res.status(clientStatus).json({
      error: {
        code: clientStatus === 413 ? 'ERR_PAYLOAD_TOO_LARGE' : 'ERR_BAD_REQUEST',
        message: clientStatus === 413 ? 'Request payload too large' : 'Malformed request',
        requestId,
      },
    });
    return;
  }

  // Unexpected: full detail goes to the server log only, keyed by requestId.
  console.error(
    JSON.stringify({
      level: 'error',
      msg: 'unhandled_error',
      requestId,
      method: req.method,
      path: redactRequestPath(req.originalUrl),
      error: err instanceof Error ? { name: err.name, message: err.message, stack: err.stack } : String(err),
    }),
  );
  const production = process.env.NODE_ENV === 'production';
  res.status(500).json({
    error: {
      code: 'ERR_INTERNAL',
      message: production
        ? 'Lỗi hệ thống nội bộ. Vui lòng thử lại.'
        : err instanceof Error
          ? err.message
          : 'Internal server error',
      requestId,
    },
  });
}
