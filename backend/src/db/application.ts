import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/quasar/client';

export function createCampusClient(connectionString: string) {
  if (decodeURIComponent(new URL(connectionString).pathname) !== '/quasar_dev') {
    throw new Error('The campus client requires quasar_dev');
  }
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }, { schema: 'quasar' }) });
}
