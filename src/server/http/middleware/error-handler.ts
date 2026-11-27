import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { FinQLError } from '@server/finql/lexer';

export function apiErrorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  void _next;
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

  const message = err instanceof Error ? err.message : 'Internal server error';
  res.status(500).json({
    error: {
      code: 'ERR_INTERNAL',
      message,
    },
  });
}
