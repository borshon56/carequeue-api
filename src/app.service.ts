import { Injectable } from '@nestjs/common';

@Injectable()
export class AppService {
  getHello() {
    return {
      service: 'careflow-api',
      status: 'ok',
      docs: '/docs',
      health: '/health/live',
    };
  }
}
