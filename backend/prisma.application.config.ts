
import "dotenv/config";
import { defineConfig } from 'prisma/config';

// Separate configuration for the application development database.
export default defineConfig({
  schema: 'prisma/application.prisma',
  migrations: {
    path: 'prisma/application-migrations'
  },
  datasource: {
    url: process.env.QUASAR_APP_DATABASE_URL ?? process.env.DATABASE_URL ?? process.env.QUASAR_DEV_DATABASE_URL
  },
});
