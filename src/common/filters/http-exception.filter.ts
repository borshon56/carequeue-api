import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

/**
 * One error contract for the whole API, so the Next.js frontend can always
 * show `message` beside a form / in a toast and log `code` + `requestId`.
 *
 * { success:false, statusCode, code, message, details?, path, requestId, timestamp }
 */
const CODE_BY_STATUS: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: 'VALIDATION_ERROR',
  [HttpStatus.UNAUTHORIZED]: 'UNAUTHORIZED',
  [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
  [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
  [HttpStatus.CONFLICT]: 'CONFLICT',
  [HttpStatus.TOO_MANY_REQUESTS]: 'RATE_LIMITED',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'SERVICE_UNAVAILABLE',
};

interface ErrorBody {
  message?: string | string[];
  code?: string;
  error?: string;
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request & { requestId?: string }>();

    const isHttp = exception instanceof HttpException;
    const statusCode = isHttp
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;

    let message = 'Something went wrong. Please try again.';
    let details: string[] | undefined;
    let code = CODE_BY_STATUS[statusCode] ?? 'INTERNAL_ERROR';

    if (isHttp) {
      const body = exception.getResponse() as string | ErrorBody;
      if (typeof body === 'string') {
        message = body;
      } else {
        if (Array.isArray(body.message)) {
          // class-validator returns one string per failing field.
          details = body.message;
          message = body.message[0] ?? message;
        } else if (body.message) {
          message = body.message;
        }
        if (body.code) code = body.code;
      }
    } else {
      // Never leak stack traces / DB errors to the client; log them here.
      this.logger.error(
        `Unhandled error on ${request.method} ${request.url}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    response.status(statusCode).json({
      success: false,
      statusCode,
      code,
      message,
      ...(details ? { details } : {}),
      path: request.url,
      requestId: request.requestId ?? null,
      timestamp: new Date().toISOString(),
    });
  }
}
