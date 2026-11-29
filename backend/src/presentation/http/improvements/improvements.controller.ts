import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import type { ImprovementListResponse, ImprovementResponse } from '@ts-coverage-improver/api-types';
import { GetImprovementUseCase } from '../../../application/improvement/get-improvement.js';
import { ListImprovementsUseCase } from '../../../application/improvement/list-improvements.js';
import { RequestImprovementUseCase } from '../../../application/improvement/request-improvement.js';
import { repositoryIdSchema } from '../repositories/repositories.schemas.js';
import {
  type ListImprovementsQuery,
  listImprovementsQuerySchema,
  type RequestImprovementBody,
  requestImprovementSchema,
  toImprovementListResponse,
  toImprovementResponse,
} from './improvements.schemas.js';

const ID = { schema: repositoryIdSchema };

@Controller()
export class ImprovementsController {
  constructor(
    private readonly requestImprovement: RequestImprovementUseCase,
    private readonly listImprovements: ListImprovementsUseCase,
    private readonly getImprovement: GetImprovementUseCase,
  ) {}

  @Post('repositories/:id/improvements')
  @HttpCode(HttpStatus.ACCEPTED)
  async request(
    @Param('id', ID) id: string,
    @Body({ schema: requestImprovementSchema }) body: RequestImprovementBody,
  ): Promise<ImprovementResponse> {
    return toImprovementResponse(await this.requestImprovement.execute(id, body.path));
  }

  @Get('repositories/:id/improvements')
  async list(
    @Param('id', ID) id: string,
    @Query({ schema: listImprovementsQuerySchema }) query: ListImprovementsQuery,
  ): Promise<ImprovementListResponse> {
    return toImprovementListResponse(await this.listImprovements.execute(id, query.path));
  }

  @Get('improvements/:id')
  async findOne(@Param('id', ID) id: string): Promise<ImprovementResponse> {
    return toImprovementResponse(await this.getImprovement.execute(id));
  }
}
