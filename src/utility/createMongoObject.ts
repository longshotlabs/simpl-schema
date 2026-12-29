import { MongoObject } from 'mongo-object'

import type { SimpleSchema } from '../SimpleSchema.js'

/**
 * Creates a MongoObject that does not look inside of blackbox values, including the items in
 * blackbox arrays.
 *
 * @param obj The document or modifier
 * @param schema The schema for the object
 * @param isModifier True if the object is a modifier. Detected from its keys if `undefined`.
 * @returns The MongoObject instance
 */
export function createMongoObject(
  obj: ConstructorParameters<typeof MongoObject>[0],
  schema: SimpleSchema,
  isModifier?: boolean
): MongoObject {
  // A blackbox key may be an array. MongoObject always loops through arrays, so their items must
  // also be blackbox keys. This has no effect for objects.
  const blackboxKeys = schema.blackboxKeys()
  const itemKeys = blackboxKeys.map((key) => `${key}.$`)
  return new MongoObject(obj, [...blackboxKeys, ...itemKeys], { isModifier })
}
