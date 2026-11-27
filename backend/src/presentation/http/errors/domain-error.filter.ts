import { type ArgumentsHost, Catch, type ExceptionFilter, HttpStatus } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { DomainErrorResponse } from '@ts-coverage-improver/api-types';
import {
  ConflictError,
  DomainError,
  NotFoundError,
  RuleViolationError,
  UpstreamError,
} from '../../../domain/shared/domain-error.js';

const STATUS_TEXT: Readonly<Record<number, string>> = {
  [HttpStatus.NOT_FOUND]: 'Not Found',
  [HttpStatus.CONFLICT]: 'Conflict',
  [HttpStatus.UNPROCESSABLE_ENTITY]: 'Unprocessable Entity',
  [HttpStatus.BAD_GATEWAY]: 'Bad Gateway',
};

export function statusForDomainError(error: DomainError): HttpStatus {
  if (error instanceof NotFoundError) return HttpStatus.NOT_FOUND;
  if (error instanceof ConflictError) return HttpStatus.CONFLICT;
  if (error instanceof RuleViolationError) return HttpStatus.UNPROCESSABLE_ENTITY;
  if (error instanceof UpstreamError) return HttpStatus.BAD_GATEWAY;
  return HttpStatus.UNPROCESSABLE_ENTITY;
}

@Catch(DomainError)
export class DomainErrorFilter implements ExceptionFilter<DomainError> {
  constructor(private readonly adapterHost: HttpAdapterHost) {}

  catch(error: DomainError, host: ArgumentsHost): void {
    const statusCode = statusForDomainError(error);
    const body: DomainErrorResponse = {
      statusCode,
      error: STATUS_TEXT[statusCode] ?? 'Error',
      code: error.code,
      message: error.message,
      ...(error.details && { details: error.details }),
    };
    this.adapterHost.httpAdapter.reply(host.switchToHttp().getResponse(), body, statusCode);
  }
}
