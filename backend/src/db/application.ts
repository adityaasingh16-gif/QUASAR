import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/quasar/client';

export function createCampusClient(connectionString: string) {
  if (!connectionString) {
    throw new Error('Database connection string is required');
  }
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }, { schema: 'quasar' }) });
}
