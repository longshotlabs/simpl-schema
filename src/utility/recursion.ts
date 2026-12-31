import { MongoObject } from 'mongo-object'

import type { SimpleSchema } from '../SimpleSchema.js'
import { AutoValueFunctionDetails, StandardSchemaKeyDefinition } from '../types.js'
import {
  ADDITIONAL_PROPERTY_KEY,
  getAdditionalPropertiesSchema,
  getAdditionalPropertyInfo
} from './additionalProperties.js'

/**
 * These are not SimpleSchema methods because a subschema may be from a different version of this
 * package.
 */

export const DEFAULT_MAX_DEPTH = 100

interface RecursionInfo {
  /** Is it possible to get from this schema back to it? */
  isInCycle: boolean
  /** Is this schema or any schema within it in a cycle? */
  isRecursive: boolean
  version: number
}

let schemaVersion = 0
const recursionInfoCache = new WeakMap<SimpleSchema, RecursionInfo>()

/** Call this whenever any schema changes */
export function resetRecursionInfo(): void {
  schemaVersion += 1
}

function getDefinitions(schema: SimpleSchema): Record<string, StandardSchemaKeyDefinition> {
  // @ts-expect-error It's fine to access private property from here
  return schema._schema
}

export function getSubschemas(definition: StandardSchemaKeyDefinition): SimpleSchema[] {
  const subschemas: SimpleSchema[] = []
  for (const { type } of definition.type.definitions) {
    if (type != null && Object.prototype.hasOwnProperty.call(type, '_schema')) {
      subschemas.push(type as SimpleSchema)
    }
  }
  return subschemas
}

function getDirectSubschemas(schema: SimpleSchema): SimpleSchema[] {
  const subschemas: SimpleSchema[] = []
  for (const definition of Object.values(getDefinitions(schema))) {
    subschemas.push(...getSubschemas(definition))
  }
  const additionalPropertiesSchema = getAdditionalPropertiesSchema(schema)
  if (additionalPropertiesSchema !== null) subschemas.push(additionalPropertiesSchema)
  return subschemas
}

/**
 * @returns All schemas within this one, at any level. Includes the schema itself only if it is
 *   within itself.
 */
export function getAllSubschemas(schema: SimpleSchema): Set<SimpleSchema> {
  const found = new Set<SimpleSchema>()
  const remaining = getDirectSubschemas(schema)
  while (remaining.length > 0) {
    const subschema = remaining.pop() as SimpleSchema
    if (found.has(subschema)) continue
    found.add(subschema)
    remaining.push(...getDirectSubschemas(subschema))
  }
  return found
}

function getRecursionInfo(schema: SimpleSchema): RecursionInfo {
  const cached = recursionInfoCache.get(schema)
  if (cached !== undefined && cached.version === schemaVersion) return cached

  const subschemas = getAllSubschemas(schema)
  const isWithinItself = subschemas.has(schema)
  const info = {
    isInCycle: isWithinItself,
    isRecursive:
      isWithinItself ||
      [...subschemas].some((subschema) => getAllSubschemas(subschema).has(subschema)),
    version: schemaVersion
  }
  recursionInfoCache.set(schema, info)
  return info
}

/**
 * @returns True if the schema is within itself, directly or within other schemas
 */
export function isInCycle(schema: SimpleSchema): boolean {
  return getRecursionInfo(schema).isInCycle
}

/**
 * @returns True if the schema or any schema within it is within itself
 */
export function isRecursive(schema: SimpleSchema): boolean {
  return getRecursionInfo(schema).isRecursive
}

/**
 * Throws an error if a schema is within itself in a way that can never be valid or that would add
 * objects forever.
 *
 * @param schema The schema that was changed
 */
export function checkRecursion(schema: SimpleSchema): void {
  if (!isInCycle(schema)) return

  // Any problem that was not there before involves this schema
  const visited = new Set<SimpleSchema>()
  const checkRequired = (current: SimpleSchema, parentKey: string): void => {
    const definitions = getDefinitions(current)
    for (const [key, definition] of Object.entries(definitions)) {
      const subschemas = getSubschemas(definition)
      if (subschemas.length !== 1 || definition.type.definitions.length !== 1) continue

      const pieces = key.split('.')
      const isRequired = pieces.every((piece, index) => {
        const { optional } = definitions[pieces.slice(0, index + 1).join('.')]
        // An array may be empty. When `optional` is a function, we don't know what it will return.
        return piece !== '$' && (optional == null || optional === false)
      })
      if (!isRequired) continue

      if (subschemas[0] === schema) {
        throw new Error(
          `"${parentKey}${key}" has the type of a schema that it is within, so it must be optional. Otherwise no object can be valid.`
        )
      }
      if (visited.has(subschemas[0])) continue
      visited.add(subschemas[0])
      checkRequired(subschemas[0], `${parentKey}${key}.`)
    }
  }
  checkRequired(schema, '')

  for (const current of getAllSubschemas(schema)) {
    if (!getAllSubschemas(current).has(schema)) continue
    for (const [key, definition] of Object.entries(getDefinitions(current))) {
      if (definition.defaultValue === undefined) continue
      if (getSubschemas(definition).some((subschema) => getAllSubschemas(subschema).has(current))) {
        throw new Error(
          `"${key}" cannot have a default value because its type is a schema that it is within`
        )
      }
    }
  }
}

interface RecursivePlace {
  /** Generic key of the object. An empty string is for the entire object. */
  key: string
  schema: SimpleSchema
  /** Generic keys of all fields that have a subschema containing this object, outermost first */
  subschemaKeys: string[]
}

interface TooDeepInfo {
  key: string
  maxDepth: number
  value: unknown
}

interface RecursivePlaces {
  places: RecursivePlace[]
  /** The first object that is too many levels deep. The search stops there. */
  tooDeep: TooDeepInfo | null
}

/** One of the schemas that might define what we have found so far */
interface SearchState {
  depth: number
  /** Key in `schema`, or an empty string if we are at the top of it */
  innerKey: string
  schema: SimpleSchema
  subschemaKeys: string[]
}

/**
 * Finds the places in an object where a recursive schema applies. All of the possible keys can't be
 * listed for a recursive schema, so we look for the ones that are in the object.
 *
 * @param schema The schema for the entire object
 * @param obj The document or modifier
 * @param isModifier True if the object is a modifier. Detected from its keys if `undefined`.
 */
export function findRecursivePlaces(
  schema: SimpleSchema,
  obj: unknown,
  isModifier?: boolean
): RecursivePlaces {
  const places: RecursivePlace[] = []
  const foundSchemas = new Map<string, SimpleSchema[]>()
  let tooDeep: TooDeepInfo | null = null

  const addPlaces = (states: SearchState[], genericKey: string, key: string, value: unknown) => {
    for (const state of states) {
      if (state.innerKey !== '' || state.depth < 0 || !isInCycle(state.schema)) continue

      // @ts-expect-error It's fine to access private property from here
      const maxDepth = state.schema._constructorOptions.maxDepth ?? DEFAULT_MAX_DEPTH
      if (!(state.depth <= maxDepth)) {
        tooDeep = { key, maxDepth, value }
        return
      }

      const schemas = foundSchemas.get(genericKey) ?? []
      if (schemas.includes(state.schema)) continue
      foundSchemas.set(genericKey, [...schemas, state.schema])
      places.push({
        key: genericKey,
        schema: state.schema,
        subschemaKeys: state.subschemaKeys
      })
    }
  }

  const getNextStates = (
    states: SearchState[],
    piece: string,
    genericKey: string
  ): SearchState[] => {
    const nextStates: SearchState[] = []
    // Without this, the number of states could double at every level
    const add = (state: SearchState): void => {
      const isFound = nextStates.some(
        (other) => other.schema === state.schema && other.innerKey === state.innerKey
      )
      if (!isFound) nextStates.push(state)
    }

    for (const state of states) {
      let currentSchema = state.schema
      let innerKey = state.innerKey === '' ? piece : `${state.innerKey}.${piece}`
      if (state.innerKey === '') {
        const additionalProperty = getAdditionalPropertyInfo(currentSchema, piece)
        if (additionalProperty !== null) {
          currentSchema = additionalProperty.schema
          innerKey = ADDITIONAL_PROPERTY_KEY
        }
      }

      const definitions = getDefinitions(currentSchema)
      if (!Object.prototype.hasOwnProperty.call(definitions, innerKey)) continue

      add({ ...state, innerKey, schema: currentSchema })
      for (const subschema of getSubschemas(definitions[innerKey])) {
        add({
          depth: isInCycle(subschema) ? state.depth + 1 : state.depth,
          innerKey: '',
          schema: subschema,
          subschemaKeys: [...state.subschemaKeys, genericKey]
        })
      }
    }
    return nextStates
  }

  const visit = (states: SearchState[], genericKey: string, key: string, value: unknown): void => {
    const isArray = Array.isArray(value)
    if (states.length === 0 || (!isArray && !MongoObject.isBasicObject(value))) return
    if (isArray) {
      const itemKey = `${genericKey}.$`
      const itemStates = getNextStates(states, '$', itemKey)
      if (itemStates.length === 0) return
      for (const [index, item] of value.entries()) {
        visit(itemStates, itemKey, `${key}.${index}`, item)
        if (tooDeep !== null) return
      }
      return
    }

    addPlaces(states, genericKey, key, value)
    visitProperties(states, genericKey, key, value as Record<string, unknown>)
  }

  // A key may have multiple pieces, and then the objects that it is within are places, too
  const visitKey = (
    states: SearchState[],
    parentGenericKey: string,
    parentKey: string,
    name: string,
    value: unknown
  ): void => {
    let currentStates = states
    let genericKey = parentGenericKey
    let key = parentKey
    const prefix = parentKey === '' ? '' : 'a.'
    const genericPieces = (MongoObject.makeKeyGeneric(prefix + name) ?? '')
      .slice(prefix.length)
      .split('.')
    const pieces = name.split('.')
    for (const [index, piece] of genericPieces.entries()) {
      genericKey = genericKey === '' ? piece : `${genericKey}.${piece}`
      key = key === '' ? pieces[index] : `${key}.${pieces[index]}`
      currentStates = getNextStates(currentStates, piece, genericKey)
      if (currentStates.length === 0) return
      if (index < genericPieces.length - 1) addPlaces(currentStates, genericKey, key, undefined)
      if (tooDeep !== null) return
    }
    visit(currentStates, genericKey, key, value)
  }

  const visitProperties = (
    states: SearchState[],
    genericKey: string,
    key: string,
    value: Record<string, unknown>
  ): void => {
    for (const name of Object.keys(value)) {
      if (tooDeep !== null) return
      visitKey(states, genericKey, key, name, value[name])
    }
  }

  const rootStates = [
    { depth: isInCycle(schema) ? 0 : -1, innerKey: '', schema, subschemaKeys: [] }
  ]
  for (const [name, value] of Object.entries(obj ?? {})) {
    if (tooDeep !== null) break
    if (isModifier === false || !name.startsWith('$')) {
      visitKey(rootStates, '', '', name, value)
    } else if (MongoObject.isBasicObject(value)) {
      for (const [key, operand] of Object.entries(value as Record<string, unknown>)) {
        if (tooDeep !== null) break
        if (name !== '$push' && name !== '$addToSet') {
          visitKey(rootStates, '', '', key, operand)
        } else if (MongoObject.isBasicObject(operand) && '$each' in (operand as object)) {
          visitKey(rootStates, '', '', key, (operand as Record<string, unknown>).$each)
        } else {
          visitKey(rootStates, '', '', `${key}.0`, operand)
        }
      }
    }
  }

  return { places, tooDeep }
}

/**
 * Changes keys in a subschema to the keys that they are in the schema that has it
 *
 * @param details An `autoValue` function in the subschema
 * @param key The generic key of the subschema
 * @param subschemaKeys Generic keys of all fields that have a subschema, up to and including `key`
 */
export function addKeyToAutoValue(
  {
    closestSubschemaFieldName,
    fieldName,
    func,
    subschemaFieldNames = []
  }: AutoValueFunctionDetails,
  key: string,
  subschemaKeys: string[]
): AutoValueFunctionDetails {
  return {
    func,
    fieldName: `${key}.${fieldName}`,
    closestSubschemaFieldName:
      closestSubschemaFieldName.length > 0 ? `${key}.${closestSubschemaFieldName}` : key,
    subschemaFieldNames: [...subschemaKeys, ...subschemaFieldNames.map((name) => `${key}.${name}`)]
  }
}

/**
 * @returns The `autoValue` functions for everything in the object that is within a recursive
 *   subschema. These are not in the list from the `autoValueFunctions` method.
 */
export function getRecursiveAutoValues(places: RecursivePlace[]): AutoValueFunctionDetails[] {
  const result: AutoValueFunctionDetails[] = []
  for (const { key, schema, subschemaKeys } of places) {
    if (key === '') continue
    for (const details of schema.autoValueFunctions()) {
      result.push(addKeyToAutoValue(details, key, subschemaKeys))
    }
  }
  return result
}
