import { prisma } from "../src/db/prisma";

async function main() {
  const identity = await prisma.$queryRaw<
    Array<{
      database: string;
      current_role: string;
      current_schema: string;
    }>
  >`
    SELECT
      current_database() AS database,
      current_user AS current_role,
      current_schema() AS current_schema
  `;

  const roomCount = await prisma.rooms.count();

  console.log("PostgreSQL identity:");
  console.log(identity[0]);

  console.log("\nPrisma model query:");
  console.log("Rooms accessible:", roomCount);

  console.log("\nPrisma connection test successful.");
}

main()
  .catch((error) => {
    console.error("Prisma connection test failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
