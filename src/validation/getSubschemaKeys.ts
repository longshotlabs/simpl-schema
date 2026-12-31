import { MongoObject } from 'mongo-object'

import { SimpleSchema } from '../SimpleSchema.js'
import {
  ADDITIONAL_PROPERTY_KEY,
  forEachKeyAncestor,
  getAdditionalPropertyInfo
} from '../utility/index.js'

/**
 * This is not a SimpleSchema method because a subschema may be from a different version
 * of this package.
 *
 * @param schema The schema to look for the key in
 * @param key A specific or generic key
 * @returns The keys of all fields that have a subschema containing the key, from the outermost
 *   to the innermost. This is empty if the key is defined directly in the schema.
 */
export default function getSubschemaKeys(schema: SimpleSchema, key: string): string[] {
  const additionalProperty = getAdditionalPropertyInfo(schema, key)
  if (additionalProperty !== null) {
    return getSubschemaKeys(additionalProperty.schema, additionalProperty.innerKey).map(
      (innerKey) => `${additionalProperty.name}${innerKey.slice(ADDITIONAL_PROPERTY_KEY.length)}`
    )
  }

  // @ts-expect-error It's fine to access private property from here
  if (!key.includes('.') || schema._hasSubSchemas === false) return []

  let subschemaKeys: string[] = []
  forEachKeyAncestor(
    key,
    (ancestor, remainder) => {
      if (subschemaKeys.length > 0) return

      const genericAncestor = MongoObject.makeKeyGeneric(ancestor)
      // @ts-expect-error It's fine to access private property from here
      const definitions = schema._schema
      if (
        genericAncestor == null ||
        !Object.prototype.hasOwnProperty.call(definitions, genericAncestor)
      ) {
        return
      }

      for (const { type } of definitions[genericAncestor].type.definitions) {
        if (!SimpleSchema.isSimpleSchema(type)) continue
        const subschema = type as SimpleSchema
        if (subschema.schema(remainder) == null) continue
        subschemaKeys = [
          ancestor,
          ...getSubschemaKeys(subschema, remainder).map((innerKey) => `${ancestor}.${innerKey}`)
        ]
        return
      }
    },
    // @ts-expect-error It's fine to access private property from here
    schema._maxKeyPieces
  )
  return subschemaKeys
}
