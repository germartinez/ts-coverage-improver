import { Module } from '@nestjs/common';
import { GetRepositoryUseCase } from '../application/repository/get-repository.js';
import { ListRepositoriesUseCase } from '../application/repository/list-repositories.js';
import { RegisterRepositoryUseCase } from '../application/repository/register-repository.js';
import { RemoveRepositoryUseCase } from '../application/repository/remove-repository.js';
import {
  REPOSITORY_STORE,
  type RepositoryStore,
} from '../application/repository/repository.store.js';
import { RepositoriesController } from '../presentation/http/repositories/repositories.controller.js';

@Module({
  controllers: [RepositoriesController],
  providers: [
    {
      provide: RegisterRepositoryUseCase,
      inject: [REPOSITORY_STORE],
      useFactory: (store: RepositoryStore) => new RegisterRepositoryUseCase(store),
    },
    {
      provide: ListRepositoriesUseCase,
      inject: [REPOSITORY_STORE],
      useFactory: (store: RepositoryStore) => new ListRepositoriesUseCase(store),
    },
    {
      provide: GetRepositoryUseCase,
      inject: [REPOSITORY_STORE],
      useFactory: (store: RepositoryStore) => new GetRepositoryUseCase(store),
    },
    {
      provide: RemoveRepositoryUseCase,
      inject: [REPOSITORY_STORE],
      useFactory: (store: RepositoryStore) => new RemoveRepositoryUseCase(store),
    },
  ],
})
export class RepositoriesModule {}
