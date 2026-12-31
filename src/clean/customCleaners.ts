import { MongoObject } from 'mongo-object'

import { SimpleSchema } from '../SimpleSchema.js'
import { CleanerContext, CleanerFunction, SchemaKeyDefinitionWithOneType } from '../types.js'
import { getAdditionalPropertiesSchema } from '../utility/additionalProperties.js'

function getOwnCleaners(ss: SimpleSchema): CleanerFunction[] {
  // A subschema may be from an older version of this package that doesn't have these
  // @ts-expect-error okay to use internal within the pkg
  return ss._cleaners ?? []
}

function hasOwnOrNestedCleaners(ss: SimpleSchema): boolean {
  if (getOwnCleaners(ss).length > 0) return true

  const additionalPropertiesSchema = getAdditionalPropertiesSchema(ss)
  if (additionalPropertiesSchema !== null && hasOwnOrNestedCleaners(additionalPropertiesSchema)) {
    return true
  }

  return Object.values(ss.schema()).some((definition) =>
    definition.type.definitions.some(
      ({ type }) =>
        SimpleSchema.isSimpleSchema(type) && hasOwnOrNestedCleaners(type as SimpleSchema)
    )
  )
}

/**
 * @returns Are there any functions from `addCleaner` to run when cleaning with this schema?
 */
export function hasCleaners(ss: SimpleSchema): boolean {
  // @ts-expect-error okay to use internal within the pkg
  return SimpleSchema._cleaners.length > 0 || hasOwnOrNestedCleaners(ss)
}

/**
 * Runs the functions from `addCleaner` for one value. The order is the same as for validators that
 * are added in the same way, with those of the innermost subschema first.
 *
 * @returns The new value, which is the same as the current one if nothing changed it
 */
export function runCleaners(ss: SimpleSchema, info: Omit<CleanerContext, 'definition'>): unknown {
  // What's inside of these is cleaned separately
  if (Array.isArray(info.value) || MongoObject.isBasicObject(info.value)) return info.value

  const schemas = [ss]
  ss.forEachAncestorSimpleSchema(info.key, (subschema) => {
    if (!schemas.includes(subschema)) schemas.unshift(subschema)
  })
  const cleaners: CleanerFunction[] = []
  for (const schema of schemas) cleaners.push(...getOwnCleaners(schema))
  // @ts-expect-error okay to use internal within the pkg
  cleaners.push(...SimpleSchema._cleaners)
  if (cleaners.length === 0) return info.value

  const fieldDefinition = ss.schema(info.key)
  const definition =
    fieldDefinition == null
      ? null
      : ({
          ...fieldDefinition,
          ...fieldDefinition.type.definitions[0]
        } as SchemaKeyDefinitionWithOneType)

  let { value } = info
  for (const cleaner of cleaners) {
    const newValue = cleaner.call({ ...info, definition, value }, value)
    if (newValue !== undefined) value = newValue
  }
  return value
}
