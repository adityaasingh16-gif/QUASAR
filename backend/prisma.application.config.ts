
import "dotenv/config";
import { defineConfig, env } from 'prisma/config';

// Separate configuration for the application development database.
export default defineConfig({
  schema: 'prisma/application.prisma',
  migrations: {
    path: 'prisma/application-migrations'
  },
  datasource: {
    url: env('QUASAR_DEV_DATABASE_URL')
  },
});
