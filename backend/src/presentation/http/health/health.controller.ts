import { Controller, Get } from '@nestjs/common';

export interface LivenessReport {
  readonly status: 'ok';
}

@Controller()
export class HealthController {
  @Get('health')
  live(): LivenessReport {
    return { status: 'ok' };
  }
}
