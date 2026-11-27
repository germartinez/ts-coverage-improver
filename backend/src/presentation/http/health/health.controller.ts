import { Controller, Get } from '@nestjs/common';

export interface LivenessReport {
  readonly status: 'ok';
}

@Controller()
export class HealthController {
  /** Liveness: the process is up. Touches no dependency, so a database outage is not a restart signal. */
  @Get('health')
  live(): LivenessReport {
    return { status: 'ok' };
  }
}
