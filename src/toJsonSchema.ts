import type { JSONSchema7 } from 'json-schema'

import { SimpleSchema } from './SimpleSchema.js'
import { SchemaKeyDefinitionWithOneType } from './types.js'
import {
  ADDITIONAL_PROPERTY_KEY,
  getAdditionalPropertiesSchema,
  isInCycle
} from './utility/index.js'

const jsonSchemaVersion = 'https://json-schema.org/draft/2020-12/schema'

/**
 * Schemas that are within themselves are in `$defs`, and there is a reference to them everywhere
 * they are used.
 */
interface References {
  definitions: Record<string, JSONSchema7>
  /** The reference for each schema, separately for blackbox fields because those are different */
  names: Map<SimpleSchema, { blackbox?: string; normal?: string }>
}

function toReference(
  simpleSchema: SimpleSchema,
  blackbox: boolean,
  references: References
): JSONSchema7 {
  const names = references.names.get(simpleSchema) ?? {}
  references.names.set(simpleSchema, names)

  const type = blackbox ? 'blackbox' : 'normal'
  let reference = names[type]
  if (reference === undefined) {
    const name = `schema${Object.keys(references.definitions).length + 1}`
    reference = `#/$defs/${name}`
    // Set these first because the schema will be found again within itself
    names[type] = reference
    references.definitions[name] = {}
    references.definitions[name] = toJSObj(simpleSchema, references, blackbox)
  }
  return { $ref: reference }
}

function toJSArray(
  ss: SimpleSchema,
  key: string,
  fieldTypeDef: SchemaKeyDefinitionWithOneType,
  references: References
): JSONSchema7 | null {
  const itemSchema = fieldDefToJsonSchema(ss, `${key}.$`, references)
  if (itemSchema == null && fieldTypeDef.blackbox !== true) return null

  const arrayDef: JSONSchema7 = { type: 'array' }
  if (itemSchema != null) arrayDef.items = itemSchema

  // These may be functions at runtime, which we ignore
  if (typeof fieldTypeDef.minCount === 'number') {
    arrayDef.minItems = fieldTypeDef.minCount
  }

  if (typeof fieldTypeDef.maxCount === 'number') {
    arrayDef.maxItems = fieldTypeDef.maxCount
  }

  return arrayDef
}

function toJsProperties(
  ss: SimpleSchema,
  references: References
): {
  properties: Record<string, JSONSchema7>
  required: string[]
} {
  const properties: Record<string, JSONSchema7> = {}
  const required: string[] = []

  for (const key of ss.objectKeys()) {
    const fieldDef = ss.schema(key)
    if (fieldDef == null) continue
    if (fieldDef.optional !== true) required.push(key)
    const schema = fieldDefToJsonSchema(ss, key, references)
    if (schema != null) properties[key] = schema
  }

  return { properties, required }
}

function getAdditionalProperties(
  simpleSchema: SimpleSchema,
  references: References
): boolean | JSONSchema7 {
  const schema = getAdditionalPropertiesSchema(simpleSchema)
  if (schema === null) return false
  const jsonSchema = fieldDefToJsonSchema(schema, ADDITIONAL_PROPERTY_KEY, references)
  // An empty object means any type
  return jsonSchema === null || Object.keys(jsonSchema).length === 0 ? true : jsonSchema
}

function toJSObj(
  simpleSchema: SimpleSchema,
  references: References,
  blackbox: boolean = false
): JSONSchema7 {
  return {
    type: 'object',
    ...toJsProperties(simpleSchema, references),
    additionalProperties: blackbox || getAdditionalProperties(simpleSchema, references)
  }
}

function fieldDefToJsonSchema(
  ss: SimpleSchema,
  key: string,
  references: References
): JSONSchema7 | null {
  const fieldDef = ss.schema(key)
  if (fieldDef == null) return null

  const itemSchemas = []

  for (const fieldTypeDef of fieldDef.type.definitions) {
    let itemSchema: JSONSchema7 | null = null

    switch (fieldTypeDef.type) {
      case String: {
        itemSchema = { type: 'string' }
        if (
          fieldTypeDef.allowedValues !== undefined &&
          typeof fieldTypeDef.allowedValues !== 'function'
        ) {
          itemSchema.enum = [...fieldTypeDef.allowedValues]
        }
        const maxLength = fieldTypeDef.maxLength ?? fieldTypeDef.max
        if (maxLength !== undefined && typeof maxLength !== 'function') {
          itemSchema.maxLength = maxLength as number
        }
        const minLength = fieldTypeDef.minLength ?? fieldTypeDef.min
        if (minLength !== undefined && typeof minLength !== 'function') {
          itemSchema.minLength = minLength as number
        }
        if (fieldTypeDef.regEx instanceof RegExp && !/[ims]/.test(fieldTypeDef.regEx.flags)) {
          itemSchema.pattern = fieldTypeDef.regEx.source
        }
        break
      }

      case Number:
      case SimpleSchema.Integer:
        itemSchema = { type: fieldTypeDef.type === Number ? 'number' : 'integer' }
        if (fieldTypeDef.max !== undefined && typeof fieldTypeDef.max !== 'function') {
          if (fieldTypeDef.exclusiveMax === true) {
            itemSchema.exclusiveMaximum = fieldTypeDef.max as number
          } else {
            itemSchema.maximum = fieldTypeDef.max as number
          }
        }
        if (fieldTypeDef.min !== undefined && typeof fieldTypeDef.min !== 'function') {
          if (fieldTypeDef.exclusiveMin === true) {
            itemSchema.exclusiveMinimum = fieldTypeDef.min as number
          } else {
            itemSchema.minimum = fieldTypeDef.min as number
          }
        }
        break

      case Boolean:
        itemSchema = { type: 'boolean' }
        break

      case Date:
        itemSchema = {
          type: 'string',
          format: 'date-time'
        }
        break

      case Array:
        itemSchema = toJSArray(ss, key, fieldTypeDef, references)
        break

      case Object:
        itemSchema = toJSObj(ss.getObjectSchema(key), references, fieldTypeDef.blackbox)
        break

      case SimpleSchema.Any:
        // In JSONSchema an empty object means any type
        itemSchema = {}
        break

      default:
        if (SimpleSchema.isSimpleSchema(fieldTypeDef.type)) {
          const subschema = fieldTypeDef.type as SimpleSchema
          itemSchema = isInCycle(subschema)
            ? toReference(subschema, fieldTypeDef.blackbox === true, references)
            : toJSObj(subschema, references, fieldTypeDef.blackbox)
        } else if (
          // support custom objects
          typeof fieldTypeDef.type === 'function'
        ) {
          itemSchema = toJSObj(ss.getObjectSchema(key), references, fieldTypeDef.blackbox)
        }
        break
    }

    if (itemSchema != null) itemSchemas.push(itemSchema)
  }

  const schema: JSONSchema7 | null =
    itemSchemas.length > 1 ? { anyOf: itemSchemas } : (itemSchemas[0] ?? null)

  if (schema != null && fieldDef.defaultValue !== undefined) {
    schema.default = fieldDef.defaultValue
  }

  return schema
}

/**
 * Convert a SimpleSchema to a JSONSchema Document.
 *
 * Notes:
 * - Date fields will become string fields with built-in 'date-time' format.
 * - JSONSchema does not support minimum or maximum values for date fields
 * - JSONSchema does not support regular expression flags, so `regEx` is ignored if it has
 *   the `i`, `m`, or `s` flag
 * - Custom validators are ignored
 * - Field definition properties that are a function are ignored
 * - Custom objects are treated as regular objects
 *
 * @param simpleSchema SimpleSchema instance to convert
 * @param id Optional ID to use for the `$id` field
 * @returns JSONSchema Document
 */
export function toJsonSchema(simpleSchema: SimpleSchema, id?: string): JSONSchema7 {
  // A reference to the entire schema is `#`
  const references: References = {
    definitions: {},
    names: new Map([[simpleSchema, { normal: '#' }]])
  }
  const schema = toJSObj(simpleSchema, references)
  return {
    ...(id != null ? { $id: id } : {}),
    $schema: jsonSchemaVersion,
    ...schema,
    ...(Object.keys(references.definitions).length > 0 ? { $defs: references.definitions } : {})
  }
}
