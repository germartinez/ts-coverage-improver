import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Put } from '@nestjs/common';
import type {
  TestVariableListResponse,
  TestVariableResponse,
} from '@ts-coverage-improver/api-types';
import { ListTestVariablesUseCase } from '../../../application/repository/list-test-variables.js';
import { RemoveTestVariableUseCase } from '../../../application/repository/remove-test-variable.js';
import { SetTestVariableUseCase } from '../../../application/repository/set-test-variable.js';
import { repositoryIdSchema } from './repositories.schemas.js';
import {
  type SetTestVariableBody,
  setTestVariableSchema,
  testVariableNameSchema,
  toTestVariableListResponse,
  toTestVariableResponse,
} from './test-variables.schemas.js';

const ID = { schema: repositoryIdSchema };
const NAME = { schema: testVariableNameSchema };

@Controller('repositories/:id/test-variables')
export class TestVariablesController {
  constructor(
    private readonly listTestVariables: ListTestVariablesUseCase,
    private readonly setTestVariable: SetTestVariableUseCase,
    private readonly removeTestVariable: RemoveTestVariableUseCase,
  ) {}

  @Get()
  async list(@Param('id', ID) id: string): Promise<TestVariableListResponse> {
    return toTestVariableListResponse(await this.listTestVariables.execute(id));
  }

  @Put(':name')
  async set(
    @Param('id', ID) id: string,
    @Param('name', NAME) name: string,
    @Body({ schema: setTestVariableSchema }) body: SetTestVariableBody,
  ): Promise<TestVariableResponse> {
    return toTestVariableResponse(await this.setTestVariable.execute(id, name, body.value));
  }

  @Delete(':name')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ID) id: string, @Param('name', NAME) name: string): Promise<void> {
    await this.removeTestVariable.execute(id, name);
  }
}
