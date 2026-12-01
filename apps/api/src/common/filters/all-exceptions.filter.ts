import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';
import { DomainError } from '../utils/errors';
import type { RequestWithUser } from '../decorators';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('HTTP');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<RequestWithUser>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: Record<string, unknown> = { message: 'Internal server error', code: 'INTERNAL' };

    if (exception instanceof DomainError) {
      status = exception.status;
      body = { message: exception.message, code: exception.code, details: exception.details };
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const r = exception.getResponse();
      body = typeof r === 'string' ? { message: r } : { ...(r as object) };
      if (Array.isArray(body.message)) body.message = (body.message as string[]).join(', ');
      body.code ??= HttpStatus[status];
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        status = 409;
        const target = (exception.meta?.target as string[] | string | undefined) ?? '';
        body = { message: `A record with this ${Array.isArray(target) ? target.join(', ') : target} already exists`, code: 'DUPLICATE' };
      } else if (exception.code === 'P2025' || exception.code === 'P2001') {
        status = 404;
        body = { message: 'Record not found', code: 'NOT_FOUND' };
      } else if (exception.code === 'P2003') {
        status = 409;
        body = { message: 'This record is referenced by other data and cannot be changed', code: 'FK_CONSTRAINT' };
      } else if (exception.code === 'P2034') {
        status = 409;
        body = { message: 'Concurrent update conflict, please retry', code: 'CONFLICT_RETRY' };
      }
    } else if (exception instanceof Prisma.PrismaClientUnknownRequestError || exception instanceof Error) {
      const msg = (exception as Error).message ?? '';
      if (msg.includes('violates check constraint')) {
        status = 409;
        body = { message: 'Operation would violate a data-integrity rule (e.g. negative stock)', code: 'CHECK_CONSTRAINT' };
      } else if (msg.includes('append-only ledger')) {
        status = 409;
        body = { message: 'Ledger entries cannot be modified', code: 'LEDGER_IMMUTABLE' };
      }
    }

    if (status >= 500) {
      this.logger.error(`${req.method} ${req.url} [${req.requestId}]`, (exception as Error)?.stack ?? String(exception));
    }
    res.status(status).json({ statusCode: status, requestId: req.requestId, ...body });
  }
}
