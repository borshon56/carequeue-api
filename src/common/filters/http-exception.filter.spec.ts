import { BadRequestException, ConflictException } from '@nestjs/common';
import { HttpExceptionFilter } from './http-exception.filter.js';
import { validateEnv } from '../../config/env.validation.js';

function runFilter(exception: unknown) {
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({
        method: 'POST',
        url: '/appointments',
        requestId: 'req-123',
      }),
    }),
  };
  new HttpExceptionFilter().catch(exception, host as never);
  return { status, body: json.mock.calls[0][0] };
}

describe('HttpExceptionFilter (one error contract for the frontend)', () => {
  it('turns validation errors into 400 with field details', () => {
    const { status, body } = runFilter(
      new BadRequestException(['email must be an email', 'password is too short']),
    );
    expect(status).toHaveBeenCalledWith(400);
    expect(body).toMatchObject({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'email must be an email',
      details: ['email must be an email', 'password is too short'],
      requestId: 'req-123',
    });
  });

  it('turns conflicts into 409 the form can display', () => {
    const { status, body } = runFilter(
      new ConflictException('Slot is already booked'),
    );
    expect(status).toHaveBeenCalledWith(409);
    expect(body.code).toBe('CONFLICT');
    expect(body.message).toBe('Slot is already booked');
  });

  it('never leaks unknown internal errors', () => {
    const { status, body } = runFilter(new Error('db password is hunter2'));
    expect(status).toHaveBeenCalledWith(500);
    expect(body.message).not.toContain('hunter2');
  });
});

describe('validateEnv', () => {
  it('rejects production boot without secrets', () => {
    expect(() => validateEnv({ NODE_ENV: 'production' })).toThrow(
      /JWT_SECRET/,
    );
  });

  it('rejects an invalid hospital time zone', () => {
    expect(() => validateEnv({ HOSPITAL_TIME_ZONE: 'Dhaka/Nowhere' })).toThrow(
      /HOSPITAL_TIME_ZONE/,
    );
  });
});
