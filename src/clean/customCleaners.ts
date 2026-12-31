import { MongoObject } from 'mongo-object'

import { SimpleSchema } from '../SimpleSchema.js'
import { CleanerContext, CleanerFunction, SchemaKeyDefinitionWithOneType } from '../types.js'
import { getAllSubschemas } from '../utility/index.js'

function getOwnCleaners(ss: SimpleSchema): CleanerFunction[] {
  // A subschema may be from an older version of this package that doesn't have these
  // @ts-expect-error okay to use internal within the pkg
  return ss._cleaners ?? []
}

/**
 * @returns Are there any functions from `addCleaner` to run when cleaning with this schema?
 */
export function hasCleaners(ss: SimpleSchema): boolean {
  // @ts-expect-error okay to use internal within the pkg
  if (SimpleSchema._cleaners.length > 0) return true
  return [ss, ...getAllSubschemas(ss)].some((schema) => getOwnCleaners(schema).length > 0)
}

/**
 * @returns The schema and all subschemas that the key is within, with the innermost first
 */
function getSchemasForKey(ss: SimpleSchema, key: string): SimpleSchema[] {
  const schemas: SimpleSchema[] = []
  // The parts of the key that we've already checked in each schema
  const visited = new Map<SimpleSchema, Set<number>>()
  const visit = (schema: SimpleSchema, innerKey: string): void => {
    const visitedLengths = visited.get(schema) ?? new Set()
    if (visitedLengths.has(innerKey.length)) return
    visited.set(schema, visitedLengths.add(innerKey.length))

    if (!schemas.includes(schema)) schemas.unshift(schema)
    schema.forEachAncestorSimpleSchema(innerKey, (subschema, _ancestor, remainder) => {
      visit(subschema, remainder)
    })
  }
  visit(ss, key)
  return schemas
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

  const cleaners: CleanerFunction[] = []
  for (const schema of getSchemasForKey(ss, info.genericKey))
    cleaners.push(...getOwnCleaners(schema))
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
