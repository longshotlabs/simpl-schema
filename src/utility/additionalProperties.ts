import type { SimpleSchema } from '../SimpleSchema.js'

/**
 * The definition for additional properties is stored as a schema that has only this key
 */
export const ADDITIONAL_PROPERTY_KEY = 'value'

interface AdditionalPropertyInfo {
  /** The key to use in `schema` */
  innerKey: string
  /** The name of the additional property */
  name: string
  /** The schema that defines the additional property as `ADDITIONAL_PROPERTY_KEY` */
  schema: SimpleSchema
}

/**
 * This is not a SimpleSchema method because a subschema may be from a different version of this
 * package.
 *
 * @param schema Any schema
 * @returns The schema that defines the additional properties, or `null` if they aren't allowed
 */
export function getAdditionalPropertiesSchema(schema: SimpleSchema): SimpleSchema | null {
  // @ts-expect-error It's fine to access private property from here
  return schema._additionalPropertiesSchema ?? null
}

/**
 * @param schema The schema that the key is for
 * @param key A generic or specific key
 * @returns Information about the additional property that the key is for or is within. Returns
 *   `null` if the schema doesn't allow additional properties or if this isn't one.
 */
export function getAdditionalPropertyInfo(
  schema: SimpleSchema,
  key: string
): AdditionalPropertyInfo | null {
  const additionalPropertiesSchema = getAdditionalPropertiesSchema(schema)
  if (additionalPropertiesSchema === null) return null

  const firstDot = key.indexOf('.')
  const name = firstDot === -1 ? key : key.slice(0, firstDot)

  // @ts-expect-error It's fine to access private property from here
  if (Object.prototype.hasOwnProperty.call(schema._schema, name)) return null

  // These could be used for prototype pollution
  if (name === '__proto__' || name === 'constructor') return null

  // Names that start with `$` are reserved for MongoDB operators. The name is only `$` when it is
  // a number in a generic key.
  if (name.startsWith('$') && name !== '$') return null

  return {
    innerKey: `${ADDITIONAL_PROPERTY_KEY}${key.slice(name.length)}`,
    name,
    schema: additionalPropertiesSchema
  }
}
