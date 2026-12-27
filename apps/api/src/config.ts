export const config = {
  port: Number(process.env.PORT ?? 4000),
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:3000',
  simulatorEnabled: (process.env.SIMULATOR_ENABLED ?? 'true').toLowerCase() !== 'false',
  simulatorIntervalMs: Number(process.env.SIMULATOR_INTERVAL_MS ?? 15000),
  confirmationTtlMinutes: Number(process.env.CONFIRMATION_TTL_MINUTES ?? 10),
};
