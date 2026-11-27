import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import type { RepositoryPageResponse, RepositoryResponse } from '@ts-coverage-improver/api-types';
import { GetRepositoryUseCase } from '../../../application/repository/get-repository.js';
import { ListRepositoriesUseCase } from '../../../application/repository/list-repositories.js';
import { RegisterRepositoryUseCase } from '../../../application/repository/register-repository.js';
import { RemoveRepositoryUseCase } from '../../../application/repository/remove-repository.js';
import {
  type ListRepositoriesQuery,
  listRepositoriesQuerySchema,
  type RegisterRepositoryBody,
  registerRepositorySchema,
  repositoryIdSchema,
  toRepositoryPageResponse,
  toRepositoryResponse,
} from './repositories.schemas.js';

const ID = { schema: repositoryIdSchema };

@Controller('repositories')
export class RepositoriesController {
  constructor(
    private readonly registerRepository: RegisterRepositoryUseCase,
    private readonly listRepositories: ListRepositoriesUseCase,
    private readonly getRepository: GetRepositoryUseCase,
    private readonly removeRepository: RemoveRepositoryUseCase,
  ) {}

  @Post()
  async register(
    @Body({ schema: registerRepositorySchema }) body: RegisterRepositoryBody,
  ): Promise<RepositoryResponse> {
    return toRepositoryResponse(await this.registerRepository.execute(body.repository));
  }

  @Get()
  async list(
    @Query({ schema: listRepositoriesQuerySchema }) query: ListRepositoriesQuery,
  ): Promise<RepositoryPageResponse> {
    return toRepositoryPageResponse(await this.listRepositories.execute(query), query);
  }

  @Get(':id')
  async findOne(@Param('id', ID) id: string): Promise<RepositoryResponse> {
    return toRepositoryResponse(await this.getRepository.execute(id));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ID) id: string): Promise<void> {
    await this.removeRepository.execute(id);
  }
}
