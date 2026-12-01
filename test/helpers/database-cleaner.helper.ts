import { DatabaseService } from '../../src/database/database.service';

/**
 * Default entities to clean in full cleanup
 */
const DEFAULT_ENTITIES = [
  'upload',
  'set',
  'exercise',
  'workout',
  'user',
] as const;

type CleanableEntity = (typeof DEFAULT_ENTITIES)[number];

type DeletableDelegate = { deleteMany: (args: object) => Promise<unknown> };

/**
 * Cleans the database by deleting all records from specified entities
 *
 * @param databaseService - The database service instance
 * @param entities - Array of entity names to clean (defaults to all entities in correct order)
 */
export const cleanDatabase = async (
  databaseService: DatabaseService,
  entities: readonly CleanableEntity[] = DEFAULT_ENTITIES,
): Promise<void> => {
  for (const entity of entities) {
    // Prisma delegates have incompatible deleteMany signatures, so a union of
    // them isn't callable; narrow to the shared shape we actually use.
    const delegate = databaseService[entity] as unknown as DeletableDelegate;
    await delegate.deleteMany({});
  }
};

/**
 * Cleans only user-related data (minimal cleanup)
 */
export const cleanUserData = async (
  databaseService: DatabaseService,
): Promise<void> => {
  await cleanDatabase(databaseService, ['upload', 'user']);
};
