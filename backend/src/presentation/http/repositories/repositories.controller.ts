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
import type {
  JobResponse,
  RepositoryFilesResponse,
  RepositoryPageResponse,
  RepositoryResponse,
} from '@ts-coverage-improver/api-types';
import { GetLatestScanUseCase } from '../../../application/job/get-latest-scan.js';
import { GetLatestSyncUseCase } from '../../../application/job/get-latest-sync.js';
import { RequestSyncUseCase } from '../../../application/job/request-sync.js';
import { GetRepositoryUseCase } from '../../../application/repository/get-repository.js';
import { ListRepositoriesUseCase } from '../../../application/repository/list-repositories.js';
import { ListRepositoryFilesUseCase } from '../../../application/repository/list-repository-files.js';
import { RegisterRepositoryUseCase } from '../../../application/repository/register-repository.js';
import { RemoveRepositoryUseCase } from '../../../application/repository/remove-repository.js';
import {
  type ListRepositoriesQuery,
  listRepositoriesQuerySchema,
  type ListRepositoryFilesQuery,
  listRepositoryFilesQuerySchema,
  type RegisterRepositoryBody,
  registerRepositorySchema,
  repositoryIdSchema,
  toRepositoryFilesResponse,
  toRepositoryPageResponse,
  toRepositoryResponse,
} from './repositories.schemas.js';
import { type LatestJobQuery, latestJobQuerySchema, toJobResponse } from './jobs.schemas.js';

const ID = { schema: repositoryIdSchema };

@Controller('repositories')
export class RepositoriesController {
  constructor(
    private readonly registerRepository: RegisterRepositoryUseCase,
    private readonly listRepositories: ListRepositoriesUseCase,
    private readonly getRepository: GetRepositoryUseCase,
    private readonly listRepositoryFiles: ListRepositoryFilesUseCase,
    private readonly removeRepository: RemoveRepositoryUseCase,
    private readonly requestSync: RequestSyncUseCase,
    private readonly getLatestSync: GetLatestSyncUseCase,
    private readonly getLatestScan: GetLatestScanUseCase,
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

  @Get(':id/files')
  async listFiles(
    @Param('id', ID) id: string,
    @Query({ schema: listRepositoryFilesQuerySchema }) query: ListRepositoryFilesQuery,
  ): Promise<RepositoryFilesResponse> {
    return toRepositoryFilesResponse(await this.listRepositoryFiles.execute(id, query), query);
  }

  @Post(':id/syncs')
  @HttpCode(HttpStatus.ACCEPTED)
  async sync(@Param('id', ID) id: string): Promise<JobResponse> {
    return toJobResponse(await this.requestSync.execute(id));
  }

  @Get(':id/syncs/latest')
  async latestSync(
    @Param('id', ID) id: string,
    @Query({ schema: latestJobQuerySchema }) query: LatestJobQuery,
  ): Promise<JobResponse> {
    return toJobResponse(await this.getLatestSync.execute(id, query.status));
  }

  @Get(':id/scans/latest')
  async latestScan(
    @Param('id', ID) id: string,
    @Query({ schema: latestJobQuerySchema }) query: LatestJobQuery,
  ): Promise<JobResponse> {
    return toJobResponse(await this.getLatestScan.execute(id, query.status));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ID) id: string): Promise<void> {
    await this.removeRepository.execute(id);
  }
}
