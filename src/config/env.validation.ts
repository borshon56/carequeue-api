/**
 * Fail fast at boot with a readable list instead of failing later with a
 * confusing database/JWT error. Secrets are required in production;
 * local development keeps working with .env defaults.
 */
export function validateEnv(
  config: Record<string, unknown>,
): Record<string, unknown> {
  const errors: string[] = [];
  const isProduction = config.NODE_ENV === 'production';

  const numeric = (key: string, min: number, max: number) => {
    const raw = config[key];
    if (raw === undefined || raw === '') return;
    const value = Number(raw);
    if (!Number.isFinite(value) || value < min || value > max) {
      errors.push(`${key} must be a number between ${min} and ${max}`);
    }
  };

  numeric('PORT', 1, 65535);
  numeric('DB_PORT', 1, 65535);
  numeric('SLOT_DURATION_MINUTES', 5, 240);
  numeric('CANCELLATION_CUTOFF_HOURS', 0, 168);
  numeric('AUTH_RATE_LIMIT_MAX', 1, 10000);

  const timeZone = config.HOSPITAL_TIME_ZONE;
  if (typeof timeZone === 'string' && timeZone) {
    try {
      Intl.DateTimeFormat('en-US', { timeZone });
    } catch {
      errors.push(`HOSPITAL_TIME_ZONE "${timeZone}" is not a valid time zone`);
    }
  }

  if (isProduction) {
    for (const key of ['DB_HOST', 'DB_USERNAME', 'DB_PASSWORD', 'DB_NAME', 'CORS_ORIGINS']) {
      if (!config[key]) errors.push(`${key} is required in production`);
    }
    const secret = config.JWT_SECRET;
    if (typeof secret !== 'string' || secret.length < 32) {
      errors.push('JWT_SECRET must be at least 32 characters in production');
    }
  }

  if (errors.length > 0) {
    throw new Error(
      `Invalid environment configuration:\n- ${errors.join('\n- ')}\nSee .env.example.`,
    );
  }
  return config;
}
