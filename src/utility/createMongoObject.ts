import { MongoObject } from 'mongo-object'

import { SimpleSchema } from '../SimpleSchema.js'
import { getAdditionalPropertiesSchema } from './additionalProperties.js'
import { forEachKeyAncestor } from './index.js'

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
  const blackboxKeys = new Set(schema.blackboxKeys())
  if (allowsAdditionalProperties(schema)) {
    addBlackboxKeysFromObject(obj, schema, isModifier, blackboxKeys)
  }

  // A blackbox key may be an array. MongoObject always loops through arrays, so their items must
  // also be blackbox keys. This has no effect for objects.
  const itemKeys = Array.from(blackboxKeys, (key) => `${key}.$`)
  return new MongoObject(obj, [...blackboxKeys, ...itemKeys], { isModifier })
}

/**
 * @returns True if the schema or any schema within it allows additional properties
 */
function allowsAdditionalProperties(schema: SimpleSchema): boolean {
  if (getAdditionalPropertiesSchema(schema) !== null) return true
  return Object.values(schema.schema()).some(({ type }) =>
    type.definitions.some(
      (definition) =>
        SimpleSchema.isSimpleSchema(definition.type) &&
        allowsAdditionalProperties(definition.type as SimpleSchema)
    )
  )
}

function isBlackboxKey(schema: SimpleSchema, key: string): boolean {
  const definitions = schema.schema(key)?.type.definitions ?? []
  return definitions.some(({ blackbox, type }) => blackbox === true || type === SimpleSchema.Any)
}

/**
 * The names of additional properties are not in the schema, so we have to look at the object to
 * find the ones that have blackbox values.
 */
function addBlackboxKeysFromObject(
  obj: unknown,
  schema: SimpleSchema,
  isModifier: boolean | undefined,
  blackboxKeys: Set<string>
): void {
  const visit = (value: unknown, key: string): void => {
    const isArray = Array.isArray(value)
    if (!isArray && !MongoObject.isBasicObject(value)) return

    const genericKey = MongoObject.makeKeyGeneric(key)
    if (genericKey === null || blackboxKeys.has(genericKey)) return

    if (isBlackboxKey(schema, genericKey)) {
      blackboxKeys.add(genericKey)
    } else if (isArray) {
      for (const item of value) visit(item, `${genericKey}.$`)
    } else {
      visitProperties(value, `${genericKey}.`)
    }
  }

  // The keys in a modifier may be for something within a blackbox value
  const visitModifierKey = (value: unknown, key: string): void => {
    let isInBlackbox = false
    forEachKeyAncestor(MongoObject.makeKeyGeneric(key) ?? key, (ancestor) => {
      if (!isBlackboxKey(schema, ancestor)) return
      blackboxKeys.add(ancestor)
      isInBlackbox = true
    })
    if (!isInBlackbox) visit(value, key)
  }

  const visitProperties = (value: unknown, prefix: string): void => {
    for (const [name, propertyValue] of Object.entries(value as Record<string, unknown>)) {
      visit(propertyValue, `${prefix}${name}`)
    }
  }

  for (const [name, value] of Object.entries(obj ?? {})) {
    if (isModifier === false || !name.startsWith('$')) {
      visit(value, name)
    } else if (MongoObject.isBasicObject(value)) {
      for (const [key, operand] of Object.entries(value as Record<string, unknown>)) {
        if (name !== '$push' && name !== '$addToSet') {
          visitModifierKey(operand, key)
        } else if (MongoObject.isBasicObject(operand) && '$each' in (operand as object)) {
          visitModifierKey((operand as Record<string, unknown>).$each, key)
        } else {
          visitModifierKey(operand, `${key}.0`)
        }
      }
    }
  }
}
