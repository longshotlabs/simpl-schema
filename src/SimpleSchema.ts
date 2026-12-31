import { MongoObject } from 'mongo-object'

import clean from './clean.js'
import { getDefaultErrorMessage } from './defaultMessages.js'
import { ClientError } from './errors.js'
import expandShorthand from './expandShorthand.js'
import SimpleSchemaGroup from './SimpleSchemaGroup.js'
import {
  AutoValueContext,
  AutoValueFunctionDetails,
  CleanerFunction,
  CleanOptions,
  DocValidatorFunction,
  PartialSchemaDefinitionWithShorthand,
  ResolvedSchemaDefinition,
  SchemaDefinition,
  SchemaDefinitionWithShorthand,
  SchemaKeyDefinition,
  SchemaKeyDefinitionWithOneType,
  SimpleSchemaOptions,
  StandardSchemaKeyDefinition,
  StandardSchemaKeyDefinitionWithSimpleTypes,
  SupportedTypes,
  ValidationError,
  ValidationMessage,
  ValidationMessages,
  ValidationOptions,
  ValidatorFunction
} from './types.js'
import {
  ADDITIONAL_PROPERTY_KEY,
  addKeyToAutoValue,
  checkRecursion,
  createMongoObject,
  forEachKeyAncestor,
  getAllSubschemas,
  getSubschemas,
  getAdditionalPropertyInfo,
  humanize,
  isEmptyObject,
  isInCycle,
  isRecursive,
  looksLikeModifier,
  removePrototypePollutionKeys,
  resetRecursionInfo
} from './utility/index.js'
import ValidationContext from './ValidationContext.js'

export const schemaDefinitionOptions = [
  'autoValue',
  'defaultValue',
  'label',
  'optional',
  'required',
  'type',
  'validationMessages'
]

const oneOfProps = [
  'allowedValues',
  'blackbox',
  'custom',
  'exclusiveMax',
  'exclusiveMin',
  'max',
  'maxCount',
  'maxLength',
  'min',
  'minCount',
  'minLength',
  'regEx',
  'skipRegExCheckForEmptyStrings',
  'trim',
  'type'
]

const propsThatCanBeFunction = [
  'allowedValues',
  'exclusiveMax',
  'exclusiveMin',
  'label',
  'max',
  'maxCount',
  'maxLength',
  'min',
  'minCount',
  'minLength',
  'optional',
  'regEx',
  'skipRegExCheckForEmptyStrings'
]

const propsThatCanBeFunctionSet = new Set(propsThatCanBeFunction)

let globalSchemaExtendVersion = 0

/** The remaining key lengths that were already checked in each schema */
type VisitedKeys = Map<SimpleSchema, Set<number>>

function makeKeyGenericFast(key: string): string | null {
  if (typeof key !== 'string') return null
  if (key.indexOf('.') === -1) return key
  return MongoObject.makeKeyGeneric(key)
}

class SimpleSchema {
  public static debug?: boolean
  public static defaultLabel?: string

  /**
   * Packages that want to allow and check additional options
   * should add the option names to this set.
   */
  public static supportedConstructorOptions = new Set([
    'additionalProperties',
    'maxDepth',
    'clean',
    'extendedCustomContext',
    'getErrorMessage',
    'humanizeAutoLabels',
    'keepRawDefinition',
    'requiredByDefault',
    'defaultLabel'
  ])

  /**
   * Packages that want to allow and check additional options
   * should add the option names to this set.
   */
  public static supportedCleanOptions = new Set([
    'autoConvert',
    'extendAutoValueContext',
    'filter',
    'getAutoValues',
    'isModifier',
    'isUpsert',
    'mongoObject',
    'mutate',
    'removeDisallowedValues',
    'removeEmptyStrings',
    'removeNulls',
    'removeNullsFromArrays',
    'trimStrings'
  ])

  public static validationErrorTransform?: (error: ClientError<ValidationError[]>) => Error
  public static version = 2
  public version: number
  // Global constructor options
  private static _constructorOptionDefaults: SimpleSchemaOptions = {
    clean: {
      autoConvert: true,
      extendAutoValueContext: {},
      filter: true,
      getAutoValues: true,
      removeDisallowedValues: false,
      removeEmptyStrings: true,
      removeNulls: false,
      removeNullsFromArrays: false,
      trimStrings: true
    },
    humanizeAutoLabels: true,
    requiredByDefault: true
  }

  private static readonly _cleaners: CleanerFunction[] = []
  private static readonly _docValidators: DocValidatorFunction[] = []
  private static readonly _validators: ValidatorFunction[] = []
  private _additionalPropertiesSchema: SimpleSchema | null = null
  private _autoValues: AutoValueFunctionDetails[] = []
  private _blackboxKeys = new Set<string>()
  private _cleaners: CleanerFunction[] = []
  private _cleanOptions: CleanOptions = {}
  private readonly _constructorOptions: SimpleSchemaOptions = {}
  private _docValidators: DocValidatorFunction[] = []
  private _firstLevelSchemaKeys: string[] = []
  private _hasForeignSubSchemas = false
  private _hasSubSchemas = false
  private _maxKeyPieces = 1
  private _objectKeysCache: Map<string, string[]> | null = null
  private _objectKeysCacheVersion = -1
  private _rawDefinition: SchemaDefinitionWithShorthand | null = null
  private _schema: ResolvedSchemaDefinition = {}
  private _schemaKeys: string[] = []
  // Named validation contexts
  private _validationContexts: Record<string, ValidationContext> = {}
  private _validators: ValidatorFunction[] = []

  constructor(schema: SchemaDefinitionWithShorthand = {}, options: SimpleSchemaOptions = {}) {
    // Stash the options object
    this._constructorOptions = {
      ...SimpleSchema._constructorOptionDefaults,
      ...options
    }
    delete this._constructorOptions.clean // stored separately below

    warnAboutUnsupportedOptions(this._constructorOptions)

    // Schema-level defaults for cleaning
    this._cleanOptions = {
      ...SimpleSchema._constructorOptionDefaults.clean,
      ...(options.clean ?? {})
    }

    // Custom validators for this instance
    this._docValidators = []

    // Clone, expanding shorthand, and store the schema object in this._schema
    this.extend(schema)

    // Clone raw definition and save if keepRawDefinition is active
    if (this._constructorOptions.keepRawDefinition === true) {
      this._rawDefinition = schema
    }

    this.version = SimpleSchema.version
  }

  /**
  /* @returns The entire raw schema definition passed in the constructor, plus any keys
  /*   added by calling `extend`
  */
  get rawDefinition(): SchemaDefinitionWithShorthand | null {
    return this._rawDefinition
  }

  forEachAncestorSimpleSchema(
    key: string,
    func: (ssInstance: SimpleSchema, ancestor: string, ancestorGenericKey: string) => void
  ): void {
    const additionalProperty = getAdditionalPropertyInfo(this, key)
    if (additionalProperty !== null) {
      const { innerKey, name, schema } = additionalProperty
      schema.forEachAncestorSimpleSchema(innerKey, (ssInstance, ancestor, ancestorGenericKey) => {
        func(
          ssInstance,
          `${name}${ancestor.slice(ADDITIONAL_PROPERTY_KEY.length)}`,
          ancestorGenericKey
        )
      })
      return
    }

    if (!this._hasSubSchemas) return
    const genericKey = makeKeyGenericFast(key)
    if (genericKey == null || genericKey.indexOf('.') === -1) return

    this._forEachOwnAncestor(genericKey, (ancestor, remainder) => {
      for (const { type } of this._schema[ancestor].type.definitions) {
        if (SimpleSchema.isSimpleSchema(type)) func(type as SimpleSchema, ancestor, remainder)
      }
    })
  }

  /**
   * Runs a function for each ancestor of a generic key that is defined directly in this schema,
   * from the longest to the shortest
   */
  private _forEachOwnAncestor(
    genericKey: string,
    func: (ancestor: string, remainder: string) => void
  ): void {
    forEachKeyAncestor(
      genericKey,
      (ancestor, remainder) => {
        if (Object.prototype.hasOwnProperty.call(this._schema, ancestor)) func(ancestor, remainder)
      },
      this._maxKeyPieces
    )
  }

  /**
   * Looks for something in this schema and then in the subschemas that a generic key is within.
   * Checks each part of the key only once for each schema. Without that, the time could double at
   * every level when recursive schemas are combined with `oneOf`.
   *
   * @param genericKey The key in this schema
   * @param check Called with each schema and the key in that schema. Return `undefined` to keep
   *   looking.
   * @returns The first result, or `undefined` if there isn't one
   */
  private _searchSchemas<T>(
    genericKey: string,
    check: (schema: SimpleSchema, key: string) => T | undefined,
    visitedKeys?: VisitedKeys
  ): T | undefined {
    const additionalProperty = getAdditionalPropertyInfo(this, genericKey)
    if (additionalProperty !== null) {
      return additionalProperty.schema._searchSchemas(
        additionalProperty.innerKey,
        check,
        visitedKeys
      )
    }

    let result = check(this, genericKey)
    if (result !== undefined || !this._hasSubSchemas) return result

    const visited: VisitedKeys = visitedKeys ?? new Map()
    this._forEachOwnAncestor(genericKey, (ancestor, remainder) => {
      if (result !== undefined || remainder.length === 0) return
      for (const { type } of this._schema[ancestor].type.definitions) {
        if (!SimpleSchema.isSimpleSchema(type)) continue
        const subschema = type as SimpleSchema

        const visitedLengths = visited.get(subschema)
        if (visitedLengths === undefined) visited.set(subschema, new Set([remainder.length]))
        else if (visitedLengths.has(remainder.length)) continue
        else visitedLengths.add(remainder.length)

        // A subschema from another copy of this package may not have this method
        result =
          typeof subschema._searchSchemas === 'function'
            ? subschema._searchSchemas(remainder, check, visited)
            : check(subschema, remainder)
        if (result !== undefined) return
      }
    })
    return result
  }

  /**
   * Returns whether the obj is a SimpleSchema object.
   * @param [obj] An object to test
   * @returns True if the given object appears to be a SimpleSchema instance
   */
  static isSimpleSchema(obj: unknown): boolean {
    if (obj == null) return false
    return obj instanceof SimpleSchema || Object.prototype.hasOwnProperty.call(obj, '_schema')
  }

  /**
   * @param key One specific or generic key for which to get the schema.
   * @returns Returns a 2-tuple.
   *
   *   First item: The SimpleSchema instance that actually defines the given key.
   *
   *   For example, if you have several nested objects, each their own SimpleSchema
   *   instance, and you pass in 'outerObj.innerObj.innermostObj.name' as the key, you'll
   *   get back the SimpleSchema instance for `outerObj.innerObj.innermostObj` key.
   *
   *   But if you pass in 'outerObj.innerObj.innermostObj.name' as the key and that key is
   *   defined in the main schema without use of subschemas, then you'll get back the main schema.
   *
   *   Second item: The part of the key that is in the found schema.
   *
   *   Always returns a tuple (array) but the values may be `null`.
   */
  nearestSimpleSchemaInstance(key: string | null): [SimpleSchema | null, string | null] {
    if (key == null) return [null, null]

    const genericKey = MongoObject.makeKeyGeneric(key)
    if (genericKey == null) return [null, null]

    if (this._schema[genericKey] !== undefined) return [this, genericKey]

    // If not defined in this schema, see if it's defined in a sub-schema
    let innerKey
    let nearestSimpleSchemaInstance: SimpleSchema | null = null
    this.forEachAncestorSimpleSchema(key, (simpleSchema, ancestor, subSchemaKey) => {
      if (nearestSimpleSchemaInstance == null && simpleSchema._schema[subSchemaKey]) {
        nearestSimpleSchemaInstance = simpleSchema
        innerKey = subSchemaKey
      }
    })

    return innerKey != null ? [nearestSimpleSchemaInstance, innerKey] : [null, null]
  }

  /**
   * @param [key] One specific or generic key for which to get the schema.
   * @returns The entire schema object or just the definition for one key.
   *
   * Note that this returns the unevaluated definition object. Use `getDefinition`
   * if you want the evaluated definition, where any properties that are functions
   * have been run to produce a result.
   *
   * This is not identical to the definition you passed in. Shorthand is expanded and
   * defaults such as `label` and `optional` are added. To get the original definition,
   * use the `keepRawDefinition` constructor option and the `rawDefinition` property.
   */
  schema(): ResolvedSchemaDefinition
  schema(key: string): StandardSchemaKeyDefinition | null
  schema(key?: string): ResolvedSchemaDefinition | StandardSchemaKeyDefinition | null {
    if (key == null) return this._schema

    const additionalProperty = getAdditionalPropertyInfo(this, key)
    if (additionalProperty !== null) {
      return additionalProperty.schema.schema(additionalProperty.innerKey)
    }

    const genericKey = makeKeyGenericFast(key)
    let keySchema: StandardSchemaKeyDefinition | null | undefined =
      genericKey == null
        ? null
        : Object.prototype.hasOwnProperty.call(this._schema, genericKey)
          ? this._schema[genericKey]
          : undefined

    // If not defined in this schema, see if it's defined in a subschema
    if (keySchema == null && genericKey != null && this._hasSubSchemas) {
      keySchema = this._searchSchemas(genericKey, (schema, innerKey) => {
        if (Object.prototype.hasOwnProperty.call(schema._schema, innerKey)) {
          return schema._schema[innerKey]
        }
        if (schema instanceof SimpleSchema) return
        return (schema as SimpleSchema).schema(innerKey) ?? undefined
      })
    }

    return keySchema as StandardSchemaKeyDefinition | null
  }

  /**
   * @param key One specific or generic key for which to get all possible schemas.
   * @returns An potentially empty array of possible definitions for one key
   *
   * Note that this returns the unevaluated definition object. Use `getDefinition`
   * if you want the evaluated definition, where any properties that are functions
   * have been run to produce a result.
   *
   * This is not identical to the definition you passed in. Shorthand is expanded and
   * defaults such as `label` and `optional` are added. To get the original definition,
   * use the `keepRawDefinition` constructor option and the `rawDefinition` property.
   */
  schemas(key: string): StandardSchemaKeyDefinition[] {
    const additionalProperty = getAdditionalPropertyInfo(this, key)
    if (additionalProperty !== null) {
      return additionalProperty.schema.schemas(additionalProperty.innerKey)
    }

    const schemas: StandardSchemaKeyDefinition[] = []

    const genericKey = makeKeyGenericFast(key)
    const keySchema =
      genericKey != null && Object.prototype.hasOwnProperty.call(this._schema, genericKey)
        ? this._schema[genericKey]
        : null
    if (keySchema != null) schemas.push(keySchema)

    // See if it's defined in any subschema
    if (this._hasSubSchemas) {
      this.forEachAncestorSimpleSchema(key, (simpleSchema, ancestor, subSchemaKey) => {
        const keyDef = simpleSchema.schema(subSchemaKey)
        if (keyDef != null) schemas.push(keyDef)
      })
    }

    return schemas
  }

  /**
   * @returns {Object} The entire schema object with subschemas merged. This is the
   * equivalent of what schema() returned in SimpleSchema < 2.0
   *
   * Note that this returns the unevaluated definition object. Use `getDefinition`
   * if you want the evaluated definition, where any properties that are functions
   * have been run to produce a result.
   *
   * This is not identical to the definition you passed in. Shorthand is expanded and
   * defaults such as `label` and `optional` are added. To get the original definition,
   * use the `keepRawDefinition` constructor option and the `rawDefinition` property.
   */
  mergedSchema(): SchemaDefinition {
    return this._mergedSchema([])
  }

  /**
   * @param ancestors The schemas that this one is within. We can't include all keys of a recursive
   *   schema, so we stop where one of these is found again.
   */
  private _mergedSchema(ancestors: SimpleSchema[]): SchemaDefinition {
    const mergedSchema: SchemaDefinition = {}
    const childAncestors = [...ancestors, this]

    this._schemaKeys.forEach((key) => {
      const keySchema = this._schema[key]
      mergedSchema[key] = keySchema

      keySchema.type.definitions.forEach((typeDef) => {
        if (!SimpleSchema.isSimpleSchema(typeDef.type)) return
        const subschema = typeDef.type as SimpleSchema
        if (childAncestors.includes(subschema)) return
        // A subschema from another copy of this package may not have the private method
        const childSchema =
          typeof subschema._mergedSchema === 'function'
            ? subschema._mergedSchema(childAncestors)
            : subschema.mergedSchema()
        Object.keys(childSchema).forEach((subKey) => {
          mergedSchema[`${key}.${subKey}`] = childSchema[subKey]
        })
      })
    })

    return mergedSchema
  }

  /**
   * Returns the evaluated definition for one key in the schema
   *
   * @param key Generic or specific schema key
   * @param [propList] Array of schema properties you need; performance optimization
   * @param [functionContext] The context to use when evaluating schema options that are functions
   * @returns The schema definition for the requested key
   */
  getDefinition(
    key: string,
    propList?: string[] | null,
    functionContext: Record<string, unknown> = {}
  ): StandardSchemaKeyDefinitionWithSimpleTypes | undefined {
    const schemaKeyDefinition = this.schema(key)
    if (schemaKeyDefinition == null) return
    return this.resolveDefinitionForSchema(key, schemaKeyDefinition, propList, functionContext)
  }

  /**
   * Returns the evaluated definition for one key in the schema
   *
   * @param key Generic or specific schema key
   * @param [propList] Array of schema properties you need; performance optimization
   * @param [functionContext] The context to use when evaluating schema options that are functions
   * @returns The schema definition for the requested key
   */
  getDefinitions(
    key: string,
    propList?: string[] | null,
    functionContext: Record<string, unknown> = {}
  ): StandardSchemaKeyDefinitionWithSimpleTypes[] {
    const schemaKeyDefinitions = this.schemas(key)
    return schemaKeyDefinitions.map((def) => {
      return this.resolveDefinitionForSchema(key, def, propList, functionContext)
    })
  }

  /**
   * Resolves the definition for one key in the schema
   *
   * @param key Generic or specific schema key
   * @param schemaKeyDefinition Unresolved definition as returned from simpleSchema.schema()
   * @param [propList] Array of schema properties you need; performance optimization
   * @param [functionContext] The context to use when evaluating schema options that are functions
   * @returns The schema definition for the requested key
   */
  resolveDefinitionForSchema(
    key: string,
    schemaKeyDefinition: StandardSchemaKeyDefinition,
    propList?: string[] | null,
    functionContext: Record<string, unknown> = {}
  ): StandardSchemaKeyDefinitionWithSimpleTypes {
    const hasPropList = Array.isArray(propList)
    const copyProps = (obj: Record<string, any>, newObj: Record<string, any>): void => {
      for (const prop of Object.keys(obj)) {
        if (hasPropList && !propList.includes(prop)) continue
        const val = obj[prop]
        // For any options that support specifying a function, evaluate the functions
        if (typeof val === 'function' && propsThatCanBeFunctionSet.has(prop)) {
          newObj[prop] = val.call({
            key,
            ...functionContext
          })
          // Inflect label if undefined
          if (prop === 'label' && typeof newObj.label !== 'string') {
            newObj.label = inflectedLabel(
              makeKeyGenericFast(key) ?? key,
              this._constructorOptions.humanizeAutoLabels
            )
          }
        } else {
          newObj[prop] = val
        }
      }
    }

    const result: StandardSchemaKeyDefinitionWithSimpleTypes = {
      type: []
    }

    copyProps(schemaKeyDefinition, result)

    // Resolve all the types and convert to a normal array to make it easier to use.
    if (Array.isArray(schemaKeyDefinition.type?.definitions)) {
      result.type = schemaKeyDefinition.type.definitions.map((typeDef) => {
        const newTypeDef: SchemaKeyDefinitionWithOneType = {
          type: String // will be overwritten
        }
        copyProps(typeDef, newTypeDef)
        return newTypeDef
      })
    }

    return result
  }

  /**
   * Returns a string identifying the best guess data type for a key. For keys
   * that allow multiple types, the first type is used. This can be useful for
   * building forms.
   *
   * @param key Generic or specific schema key
   * @returns A type string. One of:
   *  string, number, boolean, date, object, stringArray, numberArray, booleanArray,
   *  dateArray, objectArray
   */
  getQuickTypeForKey(key: string): string | undefined {
    let type

    const fieldSchema = this.schema(key)
    if (fieldSchema == null) return

    const fieldType = fieldSchema.type.singleType

    if (fieldType === String) {
      type = 'string'
    } else if (fieldType === Number || fieldType === SimpleSchema.Integer) {
      type = 'number'
    } else if (fieldType === Boolean) {
      type = 'boolean'
    } else if (fieldType === Date) {
      type = 'date'
    } else if (fieldType === Array) {
      const arrayItemFieldSchema = this.schema(`${key}.$`)
      if (arrayItemFieldSchema == null) return

      const arrayItemFieldType = arrayItemFieldSchema.type.singleType
      if (arrayItemFieldType === String) {
        type = 'stringArray'
      } else if (arrayItemFieldType === Number || arrayItemFieldType === SimpleSchema.Integer) {
        type = 'numberArray'
      } else if (arrayItemFieldType === Boolean) {
        type = 'booleanArray'
      } else if (arrayItemFieldType === Date) {
        type = 'dateArray'
      } else if (arrayItemFieldType === Object || SimpleSchema.isSimpleSchema(arrayItemFieldType)) {
        type = 'objectArray'
      }
    } else if (fieldType === Object) {
      type = 'object'
    }

    return type
  }

  /**
   * Given a key that is an Object, returns a new SimpleSchema instance scoped to that object.
   *
   * @param key Generic or specific schema key
   */
  getObjectSchema(key: string): SimpleSchema {
    const additionalProperty = getAdditionalPropertyInfo(this, key)
    if (additionalProperty !== null) {
      return additionalProperty.schema.getObjectSchema(additionalProperty.innerKey)
    }

    const newSchemaDef: SchemaDefinition = {}
    const genericKey = MongoObject.makeKeyGeneric(key)
    if (genericKey == null) throw new Error(`Unable to make a generic key for ${key}`)
    const searchString = `${genericKey}.`

    const collect = (schema: SimpleSchema, prefix: string): void => {
      schema._schemaKeys.forEach((field) => {
        const path = prefix + field
        const definition = schema._schema[field]
        if (path.startsWith(searchString)) {
          // A nested SimpleSchema already owns its children. Copying them too
          // would define the same fields twice in the scoped schema.
          newSchemaDef[path.slice(searchString.length)] = definition
        } else if (searchString.startsWith(`${path}.`)) {
          definition.type.definitions.forEach(({ type }) => {
            if (SimpleSchema.isSimpleSchema(type)) collect(type as SimpleSchema, `${path}.`)
          })
        }
      })
    }
    collect(this, '')

    // This option is only for the object that it was set for
    const definition = this.schema(genericKey)
    const subschema = definition == null ? null : getOnlySubschema(definition)
    const objectSchema = this._copyWithSchema(newSchemaDef, {
      additionalProperties: subschema?._constructorOptions?.additionalProperties ?? false
    })
    // These were written for the whole document rather than for this object
    objectSchema._validators = []
    objectSchema._docValidators = []
    return objectSchema
  }

  /**
   * @returns All of the `autoValue` functions, including those in subschemas. Does not include those
   *   within a recursive subschema because there is no limit to how many levels it has.
   */
  autoValueFunctions(): AutoValueFunctionDetails[] {
    const result: AutoValueFunctionDetails[] = [...this._autoValues]

    this._schemaKeys.forEach((key) => {
      for (const subschema of getSubschemas(this._schema[key])) {
        if (isInCycle(subschema)) continue
        for (const details of subschema.autoValueFunctions()) {
          result.push(addKeyToAutoValue(details, key, [key]))
        }
      }
    })

    return result
  }

  /**
   * @returns All of the blackbox keys, including those in subschemas. Does not include those within
   *   a recursive subschema because there is no limit to how many levels it has.
   */
  blackboxKeys(): string[] {
    const blackboxKeys = new Set(this._blackboxKeys)

    this._schemaKeys.forEach((key) => {
      for (const subschema of getSubschemas(this._schema[key])) {
        if (isInCycle(subschema)) continue
        subschema.blackboxKeys().forEach((blackboxKey) => {
          blackboxKeys.add(`${key}.${blackboxKey}`)
        })
      }
    })

    return Array.from(blackboxKeys)
  }

  /**
   * Check if the key is a nested dot-syntax key inside of a blackbox object
   * @param key Key to check
   * @returns True if key is in a black box object
   */
  keyIsInBlackBox(key: string): boolean {
    if (typeof key !== 'string' || key.indexOf('.') === -1) return false

    const additionalProperty = getAdditionalPropertyInfo(this, key)
    if (additionalProperty !== null) {
      return additionalProperty.schema.keyIsInBlackBox(additionalProperty.innerKey)
    }

    if (this._blackboxKeys.size === 0 && !this._hasSubSchemas) return false

    const genericKey = makeKeyGenericFast(key)
    if (genericKey == null) return false

    const isInBlackBox = this._searchSchemas(genericKey, (schema, innerKey) => {
      if (!(schema instanceof SimpleSchema)) {
        return (schema as SimpleSchema).keyIsInBlackBox(innerKey) ? true : undefined
      }
      if (schema._blackboxKeys.size === 0) return
      let isWithinOwnKey: true | undefined
      schema._forEachOwnAncestor(innerKey, (ancestor) => {
        if (schema._blackboxKeys.has(ancestor)) isWithinOwnKey = true
      })
      return isWithinOwnKey
    })
    return isInBlackBox === true
  }

  /**
   * @param key Key to check
   * @returns True if key is an item in a black box array or is anywhere within an item
   */
  keyIsInBlackBoxArray(key: string): boolean {
    if (!this.keyIsInBlackBox(key)) return false

    let isInBlackBoxArray = false
    forEachKeyAncestor(makeKeyGenericFast(key) as string, (ancestor, remainder) => {
      if (isInBlackBoxArray || remainder[0] !== '$') return
      const definition = this.schema(ancestor)
      if (definition !== null && definition !== undefined && isBlackboxArray(definition)) {
        isInBlackBoxArray = true
      }
    })
    return isInBlackBoxArray
  }

  // Returns true if key is explicitly allowed by the schema or implied
  // by other explicitly allowed keys.
  // The key string should have $ in place of any numeric array positions.
  allowsKey(key: string): boolean {
    if (typeof key !== 'string') return false

    // Direct match in this schema
    if (Object.prototype.hasOwnProperty.call(this._schema, key)) return true

    const additionalProperty = getAdditionalPropertyInfo(this, key)
    if (additionalProperty !== null) {
      return additionalProperty.schema.allowsKey(additionalProperty.innerKey)
    }

    // Ancestor checks only apply to dot-delimited keys when blackbox keys or subschemas exist
    if (key.indexOf('.') === -1) return false
    if (this._blackboxKeys.size === 0 && !this._hasSubSchemas) return false

    const isAllowed = this._searchSchemas(key, (schema, innerKey) => {
      if (Object.prototype.hasOwnProperty.call(schema._schema, innerKey)) return true
      if (!(schema instanceof SimpleSchema)) {
        return (schema as SimpleSchema).allowsKey(innerKey) ? true : undefined
      }
      if (schema._blackboxKeys.size === 0) return

      let isInBlackBox: true | undefined
      schema._forEachOwnAncestor(innerKey, (ancestor, remainder) => {
        if (remainder.length === 0 || !schema._blackboxKeys.has(ancestor)) return
        // If the test key is the black box key + ".$", then the test
        // key is NOT allowed unless the black box key can be an array.
        if (remainder[0] !== '$' || isBlackboxArray(schema._schema[ancestor])) isInBlackBox = true
      })
      return isInBlackBox
    })
    return isAllowed === true
  }

  private _getObjectKeysMap(): Map<string, string[]> {
    // Only cache when no foreign (duck-typed from another package copy) subschemas exist,
    // since foreign subschema .extend() calls cannot bump our module's global version counter.
    const canUseCache = !this._hasForeignSubSchemas
    if (
      canUseCache &&
      this._objectKeysCache !== null &&
      (!this._hasSubSchemas || this._objectKeysCacheVersion === globalSchemaExtendVersion)
    ) {
      return this._objectKeysCache
    }

    let foundForeignSubSchema = false
    const objectKeysMap = new Map<string, string[]>()
    const setObjectKeys = (curSchema: ResolvedSchemaDefinition, schemaParentKey?: string): void => {
      for (const rawFieldName of Object.keys(curSchema)) {
        const definition = curSchema[rawFieldName]
        const fieldName =
          schemaParentKey != null ? `${schemaParentKey}.${rawFieldName}` : rawFieldName
        const lastDot = fieldName.lastIndexOf('.')
        if (lastDot !== -1 && fieldName.slice(-2) !== '.$') {
          const parentKey = fieldName.slice(0, lastDot)
          let children = objectKeysMap.get(parentKey)
          if (children === undefined) {
            children = []
            objectKeysMap.set(parentKey, children)
          }
          children.push(fieldName.slice(lastDot + 1))
        }

        // If the current field is a nested SimpleSchema,
        // iterate over the child fields and cache their properties as well
        for (const { type } of definition.type.definitions) {
          if (SimpleSchema.isSimpleSchema(type)) {
            if (!(type instanceof SimpleSchema)) {
              foundForeignSubSchema = true
            }
            setObjectKeys((type as SimpleSchema)._schema, fieldName)
          }
        }
      }
    }

    setObjectKeys(this._schema)
    if (!foundForeignSubSchema && !this._hasForeignSubSchemas) {
      this._objectKeysCache = objectKeysMap
      this._objectKeysCacheVersion = globalSchemaExtendVersion
    } else {
      this._objectKeysCache = null
    }
    return objectKeysMap
  }

  /**
   * Returns all the child keys for the object identified by the generic prefix,
   * or all the top level keys if no prefix is supplied.
   *
   * @param [keyPrefix] The Object-type generic key for which to get child keys. Omit for
   *   top-level Object-type keys
   * @returns Array of child keys for the given object key
   */
  objectKeys(keyPrefix?: string): string[] {
    if (keyPrefix == null) return this._firstLevelSchemaKeys

    const additionalProperty = getAdditionalPropertyInfo(this, keyPrefix)
    if (additionalProperty !== null) {
      return additionalProperty.schema.objectKeys(additionalProperty.innerKey)
    }

    if (isRecursive(this)) return this._findObjectKeys(keyPrefix)

    const keys = this._getObjectKeysMap().get(keyPrefix)
    return keys !== undefined ? [...keys] : []
  }

  /**
   * Does the same as `objectKeys` without needing a list of all possible keys
   */
  private _findObjectKeys(keyPrefix: string): string[] {
    const keys = new Set<string>()
    const addChildKeys = (schema: SimpleSchema, innerKey: string): void => {
      for (const key of Object.keys(schema._schema)) {
        if (!key.startsWith(`${innerKey}.`)) continue
        const childKey = key.slice(innerKey.length + 1)
        if (childKey !== '$' && !childKey.includes('.')) keys.add(childKey)
      }
    }

    this._searchSchemas(keyPrefix, (schema, innerKey): undefined => {
      if (!(schema instanceof SimpleSchema)) {
        for (const key of (schema as SimpleSchema).objectKeys(innerKey)) keys.add(key)
        return
      }
      if (!Object.prototype.hasOwnProperty.call(schema._schema, innerKey)) return
      addChildKeys(schema, innerKey)
      for (const subschema of getSubschemas(schema._schema[innerKey])) {
        for (const key of subschema.objectKeys()) keys.add(key)
      }
    })
    return [...keys]
  }

  /**
   * Copies this schema into a new instance with the same validators, messages,
   * and options, but with different keys as defined in `schema` argument
   *
   * @param schema
   * @param options Constructor options that are different from the ones for this schema
   * @returns The new SimpleSchema instance (chainable)
   */
  _copyWithSchema(schema: SchemaDefinition, options: SimpleSchemaOptions = {}): SimpleSchema {
    const cl = new SimpleSchema(schema, { ...this._constructorOptions, ...options })
    cl._cleanOptions = { ...this._cleanOptions }
    cl._cleaners = [...this._cleaners]
    cl._validators = [...this._validators]
    cl._docValidators = [...this._docValidators]
    return cl
  }

  /**
   * Does the same as `_copyWithSchema`, and if this schema is within itself, then the new one is
   * within itself instead
   */
  private _copyWithOwnReferences(schema: SchemaDefinition): SimpleSchema {
    const cl = this._copyWithSchema(schema)
    if (!isInCycle(this)) return cl

    replaceSubschema(cl._schema, this, cl)

    // There is a copy of this for each schema, so it's fine to change it
    if (cl._additionalPropertiesSchema !== null) {
      cl._constructorOptions.additionalProperties = replaceInDefinition(
        cl._constructorOptions.additionalProperties,
        this,
        cl
      )
      replaceSubschema(cl._additionalPropertiesSchema._schema, this, cl)
    }

    globalSchemaExtendVersion += 1
    resetRecursionInfo()
    return cl
  }

  /**
   * Clones this schema into a new instance with the same schema keys, validators,
   * and options.
   *
   * @returns The new SimpleSchema instance (chainable)
   */
  clone(): SimpleSchema {
    return this._copyWithOwnReferences(this._schema)
  }

  /**
   * Extends (mutates) this schema with another schema, key by key.
   *
   * @param schema The schema or schema definition to extend onto this one
   * @param options Constructor options to change on this schema. Options that affect how
   *   definitions are processed, such as `requiredByDefault`, apply only to the keys
   *   being added.
   * @returns The SimpleSchema instance (chainable)
   */
  extend(
    schema: SimpleSchema | PartialSchemaDefinitionWithShorthand = {},
    options: SimpleSchemaOptions = {}
  ): SimpleSchema {
    if (Array.isArray(schema)) {
      throw new Error(
        'You may not pass an array of schemas to the SimpleSchema constructor or to extend()'
      )
    }

    let schemaObj: SchemaDefinition
    if (SimpleSchema.isSimpleSchema(schema)) {
      schemaObj = (schema as SimpleSchema)._schema
      // `_cleaners` is missing if the schema is from an older version of this package
      this._cleaners = this._cleaners.concat((schema as SimpleSchema)._cleaners ?? [])
      this._validators = this._validators.concat((schema as SimpleSchema)._validators)
      this._docValidators = this._docValidators.concat((schema as SimpleSchema)._docValidators)
      Object.assign(this._cleanOptions, (schema as SimpleSchema)._cleanOptions)
      Object.assign(this._constructorOptions, (schema as SimpleSchema)._constructorOptions)
    } else {
      schemaObj = expandShorthand(schema as SchemaDefinitionWithShorthand)
    }

    const { clean: cleanOptions, ...constructorOptions } = options
    warnAboutUnsupportedOptions(constructorOptions)
    Object.assign(this._cleanOptions, cleanOptions)
    Object.assign(this._constructorOptions, constructorOptions)

    schemaObj = this._extendSubschemas(schemaObj)
    const schemaKeys = Object.keys(schemaObj)
    const combinedKeys = new Set([...Object.keys(this._schema), ...schemaKeys])

    // Update all of the information cached on the instance
    schemaKeys.forEach((fieldName) => {
      const definition = standardizeDefinition(schemaObj[fieldName])

      // Merge/extend with any existing definition
      if (this._schema[fieldName] != null) {
        if (!Object.prototype.hasOwnProperty.call(this._schema, fieldName)) {
          // fieldName is actually a method from Object itself!
          throw new Error(
            `${fieldName} key is actually the name of a method on Object, please rename it`
          )
        }

        const { type: _type, ...definitionWithoutType } = definition

        this._schema[fieldName] = {
          ...this._schema[fieldName],
          ...definitionWithoutType
        }

        if (definition.type != null) {
          this._schema[fieldName].type.extend(definition.type)
        }
      } else {
        this._schema[fieldName] = definition
      }

      checkAndScrubDefinition(
        fieldName,
        this._schema[fieldName],
        this._constructorOptions,
        combinedKeys
      )
    })

    checkSchemaOverlap(this._schema)

    // Set/Reset all of these
    this._schemaKeys = Object.keys(this._schema)
    this._autoValues = []
    this._blackboxKeys = new Set()
    this._firstLevelSchemaKeys = []
    this._hasForeignSubSchemas = false
    this._hasSubSchemas = false
    this._objectKeysCache = null
    this._objectKeysCacheVersion = -1
    globalSchemaExtendVersion += 1
    this._maxKeyPieces = Math.max(1, ...this._schemaKeys.map((key) => key.split('.').length))

    // Update all of the information cached on the instance
    this._schemaKeys.forEach((fieldName) => {
      // Make sure parent has a definition in the schema. No implied objects!
      if (fieldName.includes('.')) {
        const parentFieldName = fieldName.slice(0, fieldName.lastIndexOf('.'))
        if (!Object.prototype.hasOwnProperty.call(this._schema, parentFieldName)) {
          throw new Error(`"${fieldName}" is in the schema but "${parentFieldName}" is not`)
        }
      }

      const definition = this._schema[fieldName]

      // Keep list of all top level keys
      if (!fieldName.includes('.')) {
        this._firstLevelSchemaKeys.push(fieldName)
      }

      // Keep list of all blackbox keys for passing to MongoObject constructor
      // and track nested subschemas for cache invalidation / fast paths
      // XXX For now if any oneOf type is blackbox, then the whole field is.
      let isBlackbox = false
      for (const oneOfDef of definition.type.definitions) {
        // XXX If the type is SS.Any, also consider it a blackbox
        if (!isBlackbox && (oneOfDef.blackbox === true || oneOfDef.type === SimpleSchema.Any)) {
          this._blackboxKeys.add(fieldName)
          isBlackbox = true
        }
        if (SimpleSchema.isSimpleSchema(oneOfDef.type)) {
          this._hasSubSchemas = true
          if (!(oneOfDef.type instanceof SimpleSchema)) {
            this._hasForeignSubSchemas = true
          }
        }
      }

      // Keep list of autoValue functions
      if (typeof definition.autoValue === 'function') {
        this._autoValues.push({
          closestSubschemaFieldName: '',
          fieldName,
          func: definition.autoValue
        })
      }
    })

    this._additionalPropertiesSchema = createAdditionalPropertiesSchema(this._constructorOptions)
    resetRecursionInfo()
    checkRecursion(this)

    if (this._rawDefinition != null) {
      this._rawDefinition = mergeRawDefinitions(
        this._rawDefinition,
        schema as SchemaDefinitionWithShorthand
      )
    }

    return this
  }

  /**
   * Finds keys that belong to an object that this schema already defines using a subschema,
   * and extends a copy of that subschema with them. The original subschema is not changed
   * because other schemas may use it.
   *
   * @param schemaObj The definitions being added to this schema
   * @returns The definitions that still need to be added to this schema
   */
  private _extendSubschemas(schemaObj: SchemaDefinition): SchemaDefinition {
    if (!this._hasSubSchemas) return schemaObj

    const remaining: SchemaDefinition = {}
    const subschemaDefinitions = new Map<string, SchemaDefinition>()

    for (const [key, definition] of Object.entries(schemaObj)) {
      let subschemaKey: string | undefined
      forEachKeyAncestor(key, (ancestor) => {
        // If the parent is also being redefined, then this key belongs with the new definition
        if (
          !Object.prototype.hasOwnProperty.call(schemaObj, ancestor) &&
          Object.prototype.hasOwnProperty.call(this._schema, ancestor) &&
          getOnlySubschema(this._schema[ancestor]) !== null
        ) {
          subschemaKey = ancestor
        }
      })

      if (subschemaKey === undefined) {
        remaining[key] = definition
      } else {
        const definitions = subschemaDefinitions.get(subschemaKey) ?? {}
        definitions[key.slice(subschemaKey.length + 1)] = definition
        subschemaDefinitions.set(subschemaKey, definitions)
      }
    }

    for (const [key, definitions] of subschemaDefinitions) {
      const definition = this._schema[key]
      const subschema = getOnlySubschema(definition) as SimpleSchema
      const newSubschema = subschema.clone().extend(definitions)
      this._schema[key] = {
        ...definition,
        type: new SimpleSchemaGroup(
          ...definition.type.definitions.map((typeDefinition) =>
            typeDefinition.type === subschema
              ? { ...typeDefinition, type: newSubschema }
              : typeDefinition
          )
        )
      }
    }

    return remaining
  }

  getAllowedValuesForKey(key: string): any[] | null {
    // For array fields, `allowedValues` is on the array item definition
    if (this.allowsKey(`${key}.$`)) {
      key = `${key}.$`
    }
    const allowedValues = this.get(key, 'allowedValues')

    if (Array.isArray(allowedValues) || allowedValues instanceof Set) {
      return [...allowedValues]
    }

    return null
  }

  newContext(): ValidationContext {
    return new ValidationContext(this)
  }

  namedContext(name?: string): ValidationContext {
    if (typeof name !== 'string') name = 'default'
    if (this._validationContexts[name] == null) {
      this._validationContexts[name] = new ValidationContext(this, name)
    }
    return this._validationContexts[name]
  }

  /**
   * Adds a function that can change any value when cleaning
   * @param func Called for each value other than plain objects and arrays. Returns the new value,
   *   or `undefined` to keep the current one.
   */
  addCleaner(func: CleanerFunction): void {
    this._cleaners.push(func)
  }

  addValidator(func: ValidatorFunction): void {
    this._validators.push(func)
  }

  addDocValidator(func: DocValidatorFunction): void {
    this._docValidators.push(func)
  }

  /**
   * @param obj Object or array of objects to validate.
   * @param options Same options object that ValidationContext#validate takes
   *
   * Throws an Error with name `ClientError` and `details` property containing the errors.
   */
  validate(obj: any, options: ValidationOptions = {}): void {
    // obj can be an array, in which case we validate each object in it and
    // throw as soon as one has an error
    const objects = Array.isArray(obj) && options.allowArray !== false ? obj : [obj]
    objects.forEach((oneObj) => {
      const validationContext = this.newContext()
      const isValid = validationContext.validate(oneObj, options)

      if (isValid) return

      const errors = validationContext.validationErrors()

      // In order for the message at the top of the stack trace to be useful,
      // we set it to the first validation error message.
      const message = this.messageForError(errors[0])

      const error = new ClientError<ValidationError[]>(message, 'validation-error')

      // Add meaningful error messages for each validation error.
      // Useful for display messages when using 'mdg:validated-method'.
      error.details = errors.map((errorDetail) => ({
        ...errorDetail,
        message: this.messageForError(errorDetail)
      }))

      // The primary use for the validationErrorTransform is to convert the
      // vanilla Error into a Meteor.Error until DDP is able to pass
      // vanilla errors back to the client.
      if (typeof SimpleSchema.validationErrorTransform === 'function') {
        throw SimpleSchema.validationErrorTransform(error)
      } else {
        throw error
      }
    })
  }

  /**
   * @param obj Object to validate.
   * @param options Same options object that ValidationContext#validate takes
   *
   * Returns a Promise that resolves with the errors
   */
  async validateAndReturnErrorsPromise(
    obj: any,
    options: ValidationOptions
  ): Promise<ValidationError[]> {
    const validationContext = this.newContext()
    const isValid = validationContext.validate(obj, options)

    if (isValid) return []

    // Add the `message` prop
    return validationContext.validationErrors().map((errorDetail) => {
      return { ...errorDetail, message: this.messageForError(errorDetail) }
    })
  }
  validator(
    options: ValidationOptions & { clean?: boolean; returnErrorsPromise?: boolean } = {}
  ): (obj: Record<string, any>) => void | Promise<ValidationError[]> {
    return (obj: Record<string, any>) => {
      const { clean: shouldClean, returnErrorsPromise, ...validationOptions } = options
      // Do this here and pass into both functions for better performance
      const isModifier = validationOptions.modifier === true || looksLikeModifier(obj, this)
      // `clean` does this, too, but these keys must not be in the MongoObject
      if (shouldClean === true) removePrototypePollutionKeys(obj)
      const mongoObject = createMongoObject(obj, this, isModifier)
      if (shouldClean === true) {
        this.clean(obj, { isModifier, mongoObject })
      }
      return returnErrorsPromise === true
        ? this.validateAndReturnErrorsPromise(obj, { ...validationOptions, mongoObject })
        : this.validate(obj, { ...validationOptions, mongoObject })
    }
  }
  getFormValidator(options = {}): (obj: Record<string, any>) => void | Promise<ValidationError[]> {
    return this.validator({ ...options, returnErrorsPromise: true })
  }

  clean(
    doc: Record<string | number | symbol, unknown>,
    options: CleanOptions = {}
  ): Record<string | number | symbol, unknown> {
    return clean(this, doc, options)
  }

  /**
   * Change schema labels on the fly. Useful when the user changes the language.
   *
   * @param labels A dictionary of all the new label values, by schema key.
   */
  labels(labels: Record<string, string | (() => string)>): void {
    for (const [key, label] of Object.entries(labels)) {
      if (typeof label !== 'string' && typeof label !== 'function') continue

      // Support setting labels that were actually originally defined in a sub-schema
      const [schemaInstance, innerKey] = this.nearestSimpleSchemaInstance(key)
      if (schemaInstance == null || innerKey == null) continue
      schemaInstance._schema[innerKey].label = label
    }
  }

  /**
   * Gets a field's label or all field labels
   *
   * @param key The schema key, specific or generic.
   *   Omit this argument to get a dictionary of all labels.
   * @returns The label
   */
  label(): Record<string, string>
  label(key: string): string | null
  label(key?: string): Record<string, string> | string | null {
    // Get all labels
    if (key === null || key === undefined) {
      const result: Record<string, string> = {}
      this._schemaKeys.forEach((schemaKey) => {
        result[schemaKey] = this.label(schemaKey) as string
      })
      return result
    }

    // Get label for one field
    const label = this.get(key, 'label') as string
    return label ?? null
  }

  /**
   * Gets a field's property
   *
   * @param key The schema key, specific or generic.
   * @param prop Name of the property to get for that schema key
   * @param functionContext The `this` context to use if prop is a function
   * @param oneOfIndex If the field has multiple types, the index of the one to get the property for
   * @returns The property value
   */
  get(
    key: string,
    prop: keyof StandardSchemaKeyDefinitionWithSimpleTypes | keyof StandardSchemaKeyDefinition,
    functionContext?: Record<string, unknown>,
    oneOfIndex: number = 0
  ): any {
    const def = this.getDefinition(key, ['type', prop], functionContext)

    if (def == null) return undefined

    if (schemaDefinitionOptions.includes(prop)) {
      return def[prop as keyof StandardSchemaKeyDefinitionWithSimpleTypes]
    }

    const oneType = def.type[oneOfIndex]
    if (oneType === SimpleSchema.Any) return undefined

    return (oneType as SchemaKeyDefinitionWithOneType)?.[prop as keyof StandardSchemaKeyDefinition]
  }

  // shorthand for getting defaultValue
  defaultValue(key: string): unknown {
    return this.get(key, 'defaultValue')
  }

  // Returns a string message for the given error type and key.
  // Defers to a user-provided getErrorMessage function, which
  // can do custom messages and translations, or falls back to the
  // `message` property of the error and then built-in English defaults.
  messageForError(errorInfo: ValidationError): string {
    const { name } = errorInfo

    const label = this.label(name)

    let message = getFieldMessage(this.get(name, 'validationMessages'), errorInfo, label)
    if (message !== undefined) return message

    if (this._constructorOptions.getErrorMessage !== undefined) {
      message = this._constructorOptions.getErrorMessage(errorInfo, label)
      if (message !== undefined) return message
    }

    if (globalThis.simpleSchemaGlobalConfig?.getErrorMessage !== undefined) {
      message = globalThis.simpleSchemaGlobalConfig?.getErrorMessage(errorInfo, label)
      if (message !== undefined) return message
    }

    // Custom validators may include a message in the error
    if (typeof errorInfo.message === 'string' && errorInfo.message !== '') return errorInfo.message

    return getDefaultErrorMessage(errorInfo, label)
  }

  /**
   * @method SimpleSchema#pick
   * @param {[fields]} The list of fields to pick to instantiate the subschema
   * @returns {SimpleSchema} The subschema
   */
  pick = getPickOrOmit('pick')

  /**
   * The same as `pick`, but the keys of the new schema are in the order you list them rather than
   * their original order.
   *
   * @method SimpleSchema#pickInNewOrder
   * @param {[fields]} The list of fields to pick to instantiate the subschema
   * @returns {SimpleSchema} The subschema
   */
  pickInNewOrder = getPickOrOmit('pickInNewOrder')

  /**
   * @method SimpleSchema#omit
   * @param {[fields]} The list of fields to omit to instantiate the subschema
   * @returns {SimpleSchema} The subschema
   */
  omit = getPickOrOmit('omit')

  /**
   * If you need to allow properties other than those listed above, call this from your app or package
   * @param options Additional allowed options
   */
  static extendOptions(options: string[]): void {
    // Properties that belong to each type, such as `maxLength`, are already supported. Adding them
    // here would make `get` look for them in the wrong place.
    schemaDefinitionOptions.push(...options.filter((option) => !oneOfProps.includes(option)))
  }

  static defineValidationErrorTransform(
    transform: (error: ClientError<ValidationError[]>) => Error
  ): void {
    if (typeof transform !== 'function') {
      throw new Error(
        'SimpleSchema.defineValidationErrorTransform must be passed a function that accepts an Error and returns an Error'
      )
    }
    SimpleSchema.validationErrorTransform = transform
  }

  static validate(
    obj: any,
    schema: SimpleSchema | SchemaDefinitionWithShorthand,
    options?: ValidationOptions
  ): void {
    // Allow passing just the schema object
    if (!SimpleSchema.isSimpleSchema(schema)) {
      schema = new SimpleSchema(schema as SchemaDefinitionWithShorthand)
    }

    return (schema as SimpleSchema).validate(obj, options)
  }

  static oneOf(
    ...definitions: Array<SchemaKeyDefinitionWithOneType | SupportedTypes | RegExpConstructor>
  ): SimpleSchemaGroup {
    return new SimpleSchemaGroup(...definitions)
  }

  static Any = '___Any___'

  /**
   * Adds a function that can change any value when cleaning with any schema
   */
  static addCleaner(func: CleanerFunction): void {
    SimpleSchema._cleaners.push(func)
  }

  static addValidator(func: ValidatorFunction): void {
    SimpleSchema._validators.push(func)
  }

  static addDocValidator(func: DocValidatorFunction): void {
    SimpleSchema._docValidators.push(func)
  }

  /**
   * @summary Get/set default values for SimpleSchema constructor options
   */
  static constructorOptionDefaults(options?: SimpleSchemaOptions): undefined | SimpleSchemaOptions {
    if (options == null) return SimpleSchema._constructorOptionDefaults

    SimpleSchema._constructorOptionDefaults = {
      ...SimpleSchema._constructorOptionDefaults,
      ...options,
      clean: {
        ...SimpleSchema._constructorOptionDefaults.clean,
        ...(options.clean ?? {})
      }
    }
  }

  static ErrorTypes = {
    REQUIRED: 'required',
    MIN_STRING: 'minString',
    MAX_STRING: 'maxString',
    MIN_NUMBER: 'minNumber',
    MAX_NUMBER: 'maxNumber',
    MIN_NUMBER_EXCLUSIVE: 'minNumberExclusive',
    MAX_NUMBER_EXCLUSIVE: 'maxNumberExclusive',
    MIN_DATE: 'minDate',
    MAX_DATE: 'maxDate',
    BAD_DATE: 'badDate',
    MIN_COUNT: 'minCount',
    MAX_COUNT: 'maxCount',
    MAX_DEPTH: 'maxDepth',
    MUST_BE_INTEGER: 'noDecimal',
    VALUE_NOT_ALLOWED: 'notAllowed',
    EXPECTED_TYPE: 'expectedType',
    FAILED_REGULAR_EXPRESSION: 'regEx',
    KEY_NOT_IN_SCHEMA: 'keyNotInSchema'
  }

  static Integer = 'SimpleSchema.Integer'

  static ValidationContext = ValidationContext
}

/*
 * PRIVATE
 */

// Throws an error if any fields are `type` SimpleSchema but then also
// have subfields defined outside of that.
function checkSchemaOverlap(schema: ResolvedSchemaDefinition): void {
  Object.keys(schema).forEach((key) => {
    const val = schema[key]
    if (val.type == null) throw new Error(`${key} key is missing "type"`)
    val.type.definitions.forEach((def) => {
      if (!SimpleSchema.isSimpleSchema(def.type)) return

      // @ts-expect-error
      Object.keys((def.type as SimpleSchema)._schema).forEach((subKey) => {
        const newKey = `${key}.${subKey}`
        if (Object.prototype.hasOwnProperty.call(schema, newKey)) {
          throw new Error(
            `The type for "${key}" is set to a SimpleSchema instance that defines "${key}.${subKey}", but the parent SimpleSchema instance also tries to define "${key}.${subKey}"`
          )
        }
      })
    })
  })
}

/**
 * @param fieldName The full generic schema key
 * @param shouldHumanize Humanize it
 * @returns A label based on the key
 */
function inflectedLabel(fieldName: string, shouldHumanize = false): string {
  const pieces = fieldName.split('.')
  let label
  do {
    label = pieces.pop()
  } while (label === '$' && pieces.length > 0)
  return label != null && shouldHumanize ? humanize(label) : (label ?? '')
}

function getDefaultAutoValueFunction(defaultValue: any) {
  return function defaultAutoValueFunction(this: AutoValueContext) {
    if (this.isSet) return
    if (this.operator === null) return defaultValue

    // Handle the case when pulling an object from an array the object contains a field
    // which has a defaultValue. We don't want the default value to be returned in this case
    if (this.operator === '$pull') return

    // Handle the case where we are $pushing an object into an array of objects and we
    // want any fields missing from that object to be added if they have default values
    if (this.operator === '$push') return defaultValue

    // If parent is set, we should update this position instead of $setOnInsert
    if (this.parentField().isSet) return defaultValue

    // Make sure the default value is added on upsert insert
    if (this.isUpsert) return { $setOnInsert: defaultValue }
  }
}

// Mutates def into standardized object with SimpleSchemaGroup type
function standardizeDefinition(def: SchemaKeyDefinition): StandardSchemaKeyDefinition {
  const standardizedDef: Partial<StandardSchemaKeyDefinition> = {}
  for (const prop of Object.keys(def)) {
    if (!oneOfProps.includes(prop)) {
      // @ts-expect-error Copying properties
      standardizedDef[prop] = def[prop]
    }
  }

  // Internally, all definition types are stored as groups for simplicity of access.
  // If we are extending, there may not actually be def.type, but it's okay because
  // it will be added later when the two SimpleSchemaGroups are merged.
  if (def.type instanceof SimpleSchemaGroup) {
    standardizedDef.type = def.type.clone()
  } else {
    const groupProps: Partial<SchemaKeyDefinitionWithOneType> = {}
    for (const prop of Object.keys(def)) {
      if (oneOfProps.includes(prop)) {
        // @ts-expect-error Copying properties
        groupProps[prop] = def[prop]
      }
    }
    standardizedDef.type = new SimpleSchemaGroup(groupProps as SchemaKeyDefinitionWithOneType)
  }

  return standardizedDef as StandardSchemaKeyDefinition
}

/**
 * @summary Checks and mutates definition. Clone it first.
 *   Throws errors if any problems are found.
 * @param fieldName Name of field / key
 * @param definition Field definition
 * @param options Options
 * @param allKeys Set of all field names / keys in entire schema
 */
function checkAndScrubDefinition(
  fieldName: string,
  definition: StandardSchemaKeyDefinition,
  options: SimpleSchemaOptions,
  allKeys: Set<string>
): void {
  if (definition.type == null) throw new Error(`${fieldName} key is missing "type"`)

  // Validate the field definition
  Object.keys(definition).forEach((key) => {
    if (!schemaDefinitionOptions.includes(key)) {
      throw new Error(
        `Invalid definition for ${fieldName} field: "${key}" is not a supported property`
      )
    }
  })

  checkValidationMessages(fieldName, definition.validationMessages)

  // Make sure the `type`s are OK
  let couldBeArray = false
  definition.type.definitions.forEach((typeDefinition) => {
    const { blackbox, regEx, type } = typeDefinition

    // A value of any other type would never be checked
    if (
      regEx != null &&
      typeof regEx !== 'function' &&
      !(Array.isArray(regEx) ? regEx : [regEx]).every((re) => re instanceof RegExp)
    ) {
      throw new Error(
        `Invalid definition for ${fieldName} field: "regEx" must be a regular expression or an array of regular expressions`
      )
    }

    if (type == null) {
      throw new Error(`Invalid definition for ${fieldName} field: "type" option is required`)
    }

    if (Array.isArray(type)) {
      throw new Error(
        `Invalid definition for ${fieldName} field: "type" may not be an array. Change it to Array.`
      )
    }

    if (type.constructor === Object && isEmptyObject(type as unknown as {})) {
      throw new Error(
        `Invalid definition for ${fieldName} field: "type" may not be an object. Change it to Object`
      )
    }

    checkLengthProps(fieldName, typeDefinition)

    if (type === Array && blackbox !== true) couldBeArray = true

    if (SimpleSchema.isSimpleSchema(type)) {
      // @ts-expect-error
      Object.keys((type as SimpleSchema)._schema).forEach((subKey) => {
        const newKey = `${fieldName}.${subKey}`
        if (allKeys.has(newKey)) {
          throw new Error(
            `The type for "${fieldName}" is set to a SimpleSchema instance that defines "${newKey}", but the parent SimpleSchema instance also tries to define "${newKey}"`
          )
        }
      })
    }
  })

  // If at least one of the possible types is Array, then make sure we have a
  // definition for the array items, too.
  if (couldBeArray && !allKeys.has(`${fieldName}.$`)) {
    throw new Error(
      `"${fieldName}" is Array type but the schema does not include a "${fieldName}.$" definition for the array items"`
    )
  }

  // defaultValue -> autoValue
  // We support defaultValue shortcut by converting it immediately into an
  // autoValue.

  if ('defaultValue' in definition) {
    if ('autoValue' in definition && definition.autoValue?.isDefault !== true) {
      console.warn(
        `SimpleSchema: Found both autoValue and defaultValue options for "${fieldName}". Ignoring defaultValue.`
      )
    } else {
      if (fieldName.endsWith('.$')) {
        throw new Error('An array item field (one that ends with ".$") cannot have defaultValue.')
      }
      definition.autoValue = getDefaultAutoValueFunction(definition.defaultValue)
      definition.autoValue.isDefault = true
    }
  }

  // REQUIREDNESS
  if (fieldName.endsWith('.$')) {
    definition.optional = true
  } else if (!Object.prototype.hasOwnProperty.call(definition, 'optional')) {
    if (Object.prototype.hasOwnProperty.call(definition, 'required')) {
      if (typeof definition.required === 'function') {
        // Save a reference to the `required` fn because
        // we are going to delete it from `definition` below
        const requiredFn = definition.required
        definition.optional = function optional(...args) {
          return !requiredFn.apply(this, args)
        }
      } else {
        definition.optional = definition.required !== true
      }
    } else {
      definition.optional = options.requiredByDefault === false
    }
  }

  delete definition.required

  // LABELS
  if (!Object.prototype.hasOwnProperty.call(definition, 'label')) {
    if (options.defaultLabel != null) {
      definition.label = options.defaultLabel
    } else if (SimpleSchema.defaultLabel != null) {
      definition.label = SimpleSchema.defaultLabel
    } else {
      definition.label = inflectedLabel(fieldName, options.humanizeAutoLabels)
    }
  }
}

function checkValidationMessages(fieldName: string, validationMessages: unknown): void {
  if (validationMessages === undefined) return

  const messages =
    typeof validationMessages === 'object' &&
    validationMessages !== null &&
    !Array.isArray(validationMessages)
      ? Object.values(validationMessages)
      : [validationMessages]

  if (!messages.every((message) => typeof message === 'string' || typeof message === 'function')) {
    throw new Error(
      `Invalid definition for ${fieldName} field: "validationMessages" must be a string, a function, or an object in which every value is a string or a function`
    )
  }
}

/**
 * @returns The message that the `validationMessages` property of a field has for an error, if any
 */
function getFieldMessage(
  validationMessages: ValidationMessages | undefined,
  error: ValidationError,
  label: string | null
): string | undefined {
  let message: ValidationMessage | undefined
  if (typeof validationMessages !== 'object') {
    message = validationMessages
  } else if (Object.prototype.hasOwnProperty.call(validationMessages, error.type)) {
    message = validationMessages[error.type]
  }

  return typeof message === 'function' ? message(error, label) : message
}

function getNoLabel(): undefined {}

/**
 * @param options The constructor options of a schema
 * @returns A schema that has the definition for additional properties as its only field, or `null`
 *   if they aren't allowed. The field is always optional.
 */
function createAdditionalPropertiesSchema(options: SimpleSchemaOptions): SimpleSchema | null {
  const { additionalProperties, ...otherOptions } = options
  if (additionalProperties == null || additionalProperties === false) return null

  const schemaObj = expandShorthand({
    [ADDITIONAL_PROPERTY_KEY]:
      additionalProperties === true ? SimpleSchema.Any : additionalProperties
  } as SchemaDefinitionWithShorthand)

  const definition = schemaObj[ADDITIONAL_PROPERTY_KEY]
  if (
    (definition.required != null && definition.required !== false) ||
    (definition.optional != null && definition.optional !== true)
  ) {
    throw new Error('The "additionalProperties" option cannot have a definition that is required')
  }
  definition.optional = true

  // When a label function returns nothing, the label is based on the key, which has the name of
  // the additional property
  if (options.defaultLabel == null && SimpleSchema.defaultLabel == null) {
    for (const fieldDefinition of Object.values(schemaObj)) {
      fieldDefinition.label ??= getNoLabel as unknown as () => string
    }
  }

  const schema = new SimpleSchema(schemaObj, {
    ...otherOptions,
    additionalProperties: false,
    keepRawDefinition: false
  })

  // We look for automatic values by key, and the names of additional properties are not known
  const hasAutoValue = [schema, ...getAllSubschemas(schema)].some(
    // @ts-expect-error It's fine to access private property from here
    ({ _autoValues }) => _autoValues.length > 0
  )
  if (hasAutoValue) {
    throw new Error(
      'The "additionalProperties" option cannot have a definition with "autoValue" or "defaultValue", including within a subschema'
    )
  }

  return schema
}

function checkLengthProps(fieldName: string, definition: SchemaKeyDefinitionWithOneType): void {
  for (const [lengthProp, prop] of [
    ['maxLength', 'max'],
    ['minLength', 'min']
  ] as const) {
    if (definition[lengthProp] == null) continue

    if (definition.type !== String) {
      throw new Error(
        `Invalid definition for ${fieldName} field: "${lengthProp}" is supported only when "type" is String`
      )
    }

    if (definition[prop] != null) {
      throw new Error(
        `Invalid definition for ${fieldName} field: "${prop}" and "${lengthProp}" cannot both be set`
      )
    }
  }
}

function warnAboutUnsupportedOptions(options: SimpleSchemaOptions): void {
  Object.getOwnPropertyNames(options).forEach((opt) => {
    if (!SimpleSchema.supportedConstructorOptions.has(opt)) {
      console.warn(`Unsupported "${opt}" option passed to SimpleSchema constructor`)
    }
  })
}

/**
 * @returns The subschema that a definition has as its type. Returns `null` if there isn't one
 *   or if there are multiple, in which case it's not clear which one a key belongs to.
 */
function getOnlySubschema(definition: StandardSchemaKeyDefinition): SimpleSchema | null {
  const subschemas = definition.type.definitions.filter(({ type }) =>
    SimpleSchema.isSimpleSchema(type)
  )
  return subschemas.length === 1 ? (subschemas[0].type as SimpleSchema) : null
}

// A SimpleSchema instance may be used in place of a definition object
function getRawDefinition(
  definition: SimpleSchema | SchemaDefinitionWithShorthand
): SchemaDefinitionWithShorthand {
  if (!SimpleSchema.isSimpleSchema(definition)) return definition as SchemaDefinitionWithShorthand
  const schema = definition as SimpleSchema
  return schema.rawDefinition == null ? schema.schema() : getRawDefinition(schema.rawDefinition)
}

/**
 * Merges raw definitions the same way that `extend` does. If a key is in both and both
 * definitions are longhand, their properties are merged.
 */
function mergeRawDefinitions(
  current: SchemaDefinitionWithShorthand,
  added: SchemaDefinitionWithShorthand
): SchemaDefinitionWithShorthand {
  const merged = { ...getRawDefinition(current) }
  for (const [key, definition] of Object.entries(getRawDefinition(added))) {
    merged[key] =
      MongoObject.isBasicObject(merged[key]) && MongoObject.isBasicObject(definition)
        ? { ...(merged[key] as object), ...(definition as SchemaKeyDefinitionWithOneType) }
        : definition
  }
  return merged
}

function replaceInGroup(
  group: SimpleSchemaGroup,
  subschema: SimpleSchema,
  newSubschema: SimpleSchema
): SimpleSchemaGroup {
  return new SimpleSchemaGroup(
    ...group.definitions.map((definition) =>
      definition.type === subschema ? { ...definition, type: newSubschema } : definition
    )
  )
}

/**
 * Changes all definitions that have one subschema as the type to have another one
 */
function replaceSubschema(
  schema: ResolvedSchemaDefinition,
  subschema: SimpleSchema,
  newSubschema: SimpleSchema
): void {
  for (const [key, definition] of Object.entries(schema)) {
    if (!getSubschemas(definition).includes(subschema)) continue
    // The current definition and group may be shared with the original schema
    schema[key] = { ...definition, type: replaceInGroup(definition.type, subschema, newSubschema) }
  }
}

/**
 * Does the same as `replaceSubschema` for a definition that may be in any shorthand format
 */
function replaceInDefinition(
  definition: any,
  subschema: SimpleSchema,
  newSubschema: SimpleSchema
): any {
  if (definition === subschema) return newSubschema
  if (definition instanceof SimpleSchemaGroup) {
    return replaceInGroup(definition, subschema, newSubschema)
  }
  if (Array.isArray(definition)) {
    return definition.map((item) => replaceInDefinition(item, subschema, newSubschema))
  }
  if (MongoObject.isBasicObject(definition)) {
    return {
      ...definition,
      type: replaceInDefinition(definition.type, subschema, newSubschema)
    }
  }
  return definition
}

type PickOrOmit = 'pick' | 'pickInNewOrder' | 'omit'

function getPickOrOmit(type: PickOrOmit) {
  return function pickOrOmit(this: SimpleSchema, ...args: string[]): SimpleSchema {
    // @ts-expect-error It's fine to access private property from here
    const schema: ResolvedSchemaDefinition = this._schema
    const selected = new Map<string, StandardSchemaKeyDefinition>()

    for (const [key, definition] of Object.entries(schema)) {
      // If they are picking/omitting an object or array field, we need to also include everything under it
      if (args.some((wantedKey) => key === wantedKey || key.startsWith(`${wantedKey}.`))) {
        if (type !== 'omit') selected.set(key, definition)
        continue
      }

      // Any wanted keys that are under this one might be defined in a subschema
      const childKeys = args
        .filter((wantedKey) => wantedKey.startsWith(`${key}.`))
        .map((wantedKey) => wantedKey.slice(key.length + 1))
      const newDefinition =
        childKeys.length > 0 ? pickOrOmitInSubschemas(type, definition, childKeys) : definition

      if (type === 'omit' || newDefinition !== definition) selected.set(key, newDefinition)
    }

    // A picked key can't be in the schema without its ancestors
    if (type !== 'omit') {
      for (const key of selected.keys()) {
        forEachKeyAncestor(key, (ancestor) => {
          if (!selected.has(ancestor)) selected.set(ancestor, schema[ancestor])
        })
      }
    }

    const orderedKeys = Object.keys(schema)
    if (type === 'pickInNewOrder') {
      // The position of a key is that of the first wanted key that is the same, above it, or
      // under it. Keys with the same position keep their original order.
      const positions = new Map(
        orderedKeys.map((key) => [
          key,
          args.findIndex(
            (wantedKey) =>
              key === wantedKey ||
              key.startsWith(`${wantedKey}.`) ||
              wantedKey.startsWith(`${key}.`)
          )
        ])
      )
      orderedKeys.sort((a, b) => (positions.get(a) as number) - (positions.get(b) as number))
    }

    const newSchema: SchemaDefinition = {}
    for (const key of orderedKeys) {
      const definition = selected.get(key)
      if (definition !== undefined) newSchema[key] = definition
    }

    // @ts-expect-error It's fine to access private method from here
    return this._copyWithOwnReferences(newSchema)
  }
}

/**
 * Picks or omits keys in any subschemas that a definition has as its type. Returns
 * the same definition if none of the keys are in a subschema.
 */
function pickOrOmitInSubschemas(
  type: PickOrOmit,
  definition: StandardSchemaKeyDefinition,
  keys: string[]
): StandardSchemaKeyDefinition {
  let didChange = false
  const typeDefinitions: SchemaKeyDefinitionWithOneType[] = []

  for (const typeDefinition of definition.type.definitions) {
    if (!SimpleSchema.isSimpleSchema(typeDefinition.type)) {
      typeDefinitions.push(typeDefinition)
      continue
    }

    const subschema = typeDefinition.type as SimpleSchema
    // A subschema may be from an older version of this package that doesn't have `pickInNewOrder`
    const method = typeof subschema[type] === 'function' ? type : 'pick'
    const newSubschema = subschema[method](...keys)

    // For `oneOf`, leave out subschemas that have none of the picked keys
    if (type !== 'omit' && Object.keys(newSubschema.schema()).length === 0) continue

    didChange = true
    typeDefinitions.push({ ...typeDefinition, type: newSubschema })
  }

  return didChange ? { ...definition, type: new SimpleSchemaGroup(...typeDefinitions) } : definition
}

/**
 * @returns True if the value may be an array that has no validation for its items
 */
function isBlackboxArray(definition: StandardSchemaKeyDefinition): boolean {
  return definition.type.definitions.some(
    ({ blackbox, type }) => type === SimpleSchema.Any || (type === Array && blackbox === true)
  )
}

export { SimpleSchema, ValidationContext }
