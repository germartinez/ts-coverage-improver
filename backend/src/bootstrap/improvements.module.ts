import { Module } from '@nestjs/common';
import { GetImprovementUseCase } from '../application/improvement/get-improvement.js';
import {
  IMPROVEMENT_STORE,
  type ImprovementStore,
} from '../application/improvement/improvement.store.js';
import { ListImprovementsUseCase } from '../application/improvement/list-improvements.js';
import { RequestImprovementUseCase } from '../application/improvement/request-improvement.js';
import { JOB_STORE, type JobStore } from '../application/job/job.store.js';
import {
  REPOSITORY_STORE,
  type RepositoryStore,
} from '../application/repository/repository.store.js';
import { ImprovementsController } from '../presentation/http/improvements/improvements.controller.js';
import { ID_GENERATOR, type IdGenerator } from '../application/shared/id-generator.js';

@Module({
  controllers: [ImprovementsController],
  providers: [
    {
      provide: RequestImprovementUseCase,
      inject: [REPOSITORY_STORE, IMPROVEMENT_STORE, ID_GENERATOR],
      useFactory: (
        repositories: RepositoryStore,
        improvements: ImprovementStore,
        ids: IdGenerator,
      ) => new RequestImprovementUseCase(repositories, improvements, ids),
    },
    {
      provide: ListImprovementsUseCase,
      inject: [REPOSITORY_STORE, IMPROVEMENT_STORE, JOB_STORE],
      useFactory: (repositories: RepositoryStore, improvements: ImprovementStore, jobs: JobStore) =>
        new ListImprovementsUseCase(repositories, improvements, jobs),
    },
    {
      provide: GetImprovementUseCase,
      inject: [IMPROVEMENT_STORE, JOB_STORE],
      useFactory: (improvements: ImprovementStore, jobs: JobStore) =>
        new GetImprovementUseCase(improvements, jobs),
    },
  ],
})
export class ImprovementsModule {}
