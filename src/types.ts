import { MongoObject } from 'mongo-object'

import { SimpleSchema } from './SimpleSchema.js'
import SimpleSchemaGroup from './SimpleSchemaGroup.js'
import ValidationContext from './ValidationContext.js'

export interface GlobalConfig {
  getErrorMessage?: GetErrorMessageFn
}

declare global {
  var simpleSchemaGlobalConfig: GlobalConfig
}

export type AllowedValues = any[] | Set<any>

export type ValueOrFunctionThatReturnsValue<T> = T | (() => T)

export interface AutoValueFunction {
  (this: AutoValueContext, obj: any): any
  isDefault?: boolean
}

export interface AutoValueFunctionDetails {
  closestSubschemaFieldName: string
  fieldName: string
  func: AutoValueFunction
  /** Generic keys of all fields that have a subschema containing this field, outermost first */
  subschemaFieldNames?: string[]
}

export type CustomAutoValueContext = Record<string, unknown>
export type CustomValidatorContext = Record<string, unknown>

export interface CleanOptions {
  /**
   * Should cleaning try to automatically convert the type of values to match the type expected by the schema?
   * @default true
   */
  autoConvert?: boolean
  /**
   * This object will be added to the `this` context of autoValue functions.
   */
  extendAutoValueContext?: CustomAutoValueContext
  /**
   * Should cleaning delete any properties of the object that are not present in the schema?
   * @default true
   */
  filter?: boolean
  /**
   * Should cleaning use defaultValue and autoValue functions to automatically add values for some fields?
   * @default true
   */
  getAutoValues?: boolean
  /**
   * Is the object being cleaned a MongoDB modifier document? By default, this is true
   * if any top-level key starts with `$` and is not defined in the schema.
   */
  isModifier?: boolean
  /**
   * Will the modifier object being cleaned be used to do an upsert? This is used
   * to determine whether $setOnInsert should be added to it for default values.
   * @default false
   */
  isUpsert?: boolean
  /**
   * If you already have the MongoObject instance, pass it to improve performance.
   */
  mongoObject?: MongoObject
  /**
   * Should cleaning mutate the input object? Set this to true to improve performance if you don't mind mutating the object you're cleaning.
   */
  mutate?: boolean
  /**
   * Should cleaning remove values that are not in the `allowedValues` list for the field?
   * This is skipped for fields where `allowedValues` is a function.
   * @default false
   */
  removeDisallowedValues?: boolean
  /**
   * Should cleaning remove keys in a normal object or a $set object where the value is an empty string?
   * @default true
   */
  removeEmptyStrings?: boolean
  /**
   * Should cleaning remove keys in a normal object or a $set object where the value is `null`?
   * This does not affect array items. Use `removeNullsFromArrays` for those.
   * @default false
   */
  removeNulls?: boolean
  /**
   * Should cleaning remove all null items from all arrays? Set to true only if you don't have any sparse arrays.
   * @default false
   */
  removeNullsFromArrays?: boolean
  /**
   * Should cleaning remove whitespace characters from the beginning and end of all strings?
   * @default true
   */
  trimStrings?: boolean
}

export interface NodeContext {
  genericKey: string
  isArrayItem: boolean
  key: string
  operator: string
  position: string
  remove: () => void
  updateValue: (newValue: any) => void
  value: any
}

export interface CleanerContext {
  /**
   * The definition of the field, or `null` if it isn't in the schema. Properties that are functions
   * are not evaluated.
   */
  definition: SchemaKeyDefinitionWithOneType | null
  genericKey: string
  isModifier: boolean
  key: string
  operator: string | null
  value: any
}

export type CleanerFunction = (this: CleanerContext, value: any) => unknown

export type GetErrorMessageFn = (error: ValidationError, label: string | null) => string | undefined

export interface SimpleSchemaOptions {
  /**
   * Allow top-level keys that are not in this schema? Pass a definition to clean and validate
   * their values. This does not affect the keys of nested objects. `false` by default.
   */
  additionalProperties?: boolean | SchemaKeyDefinitionWithShorthand
  clean?: CleanOptions
  defaultLabel?: string
  /**
   * This object will be added to the `this` context of validation functions every time
   * this schema is used for validation. The `validate` option with the same name takes precedence.
   */
  extendedCustomContext?: CustomValidatorContext
  getErrorMessage?: GetErrorMessageFn
  humanizeAutoLabels?: boolean
  keepRawDefinition?: boolean
  /**
   * How many levels deep an object can be when this schema is within itself. 100 by default.
   */
  maxDepth?: number
  requiredByDefault?: boolean
}

export interface TypeDefinitionProps {
  allowedValues?: AllowedValues | (() => AllowedValues)
  blackbox?: boolean
  custom?: ValidatorFunction
  exclusiveMax?: boolean
  exclusiveMin?: boolean
  maxCount?: number
  /** For a string, use `maxLength` instead */
  max?: number | Date | (() => number | Date)
  /** The maximum number of characters in a string */
  maxLength?: number | (() => number)
  minCount?: number
  /** For a string, use `minLength` instead */
  min?: number | Date | (() => number | Date)
  /** The minimum number of characters in a string */
  minLength?: number | (() => number)
  regEx?: RegExp | RegExp[]
  skipRegExCheckForEmptyStrings?: boolean
  trim?: boolean
}

export interface FunctionOptionContext {
  key?: string | null
  [prop: string]: unknown
}

export type ValidationMessage = string | GetErrorMessageFn
export type ValidationMessages = ValidationMessage | Record<string, ValidationMessage>

export interface SchemaKeyDefinitionBase extends TypeDefinitionProps {
  autoValue?: AutoValueFunction
  defaultValue?: any
  label?: string | ((this: FunctionOptionContext) => string)
  optional?: boolean | (() => boolean)
  required?: boolean | (() => boolean)
  /**
   * Messages for the validation errors of this field. Use an object to set a message for each error
   * type.
   */
  validationMessages?: ValidationMessages
}

export interface SchemaKeyDefinitionWithOneType extends SchemaKeyDefinitionBase {
  type: SupportedTypes
}

export interface StandardSchemaKeyDefinition extends SchemaKeyDefinitionBase {
  type: SimpleSchemaGroup
}

export interface StandardSchemaKeyDefinitionWithSimpleTypes extends SchemaKeyDefinitionBase {
  type: Array<SchemaKeyDefinitionWithOneType | '___Any___'>
}

export type SchemaKeyDefinition = StandardSchemaKeyDefinition | SchemaKeyDefinitionWithOneType
export type SchemaKeyDefinitionWithShorthand =
  | StandardSchemaKeyDefinition
  | SchemaKeyDefinitionWithOneType
  | SupportedTypes
  | RegExpConstructor
  | SimpleSchemaGroup
  | SupportedTypes[]
export type PartialSchemaKeyDefinitionWithShorthand =
  | StandardSchemaKeyDefinition
  | Partial<SchemaKeyDefinitionWithOneType>
  | SupportedTypes
  | RegExpConstructor
  | SimpleSchemaGroup
  | SupportedTypes[]

export type SchemaDefinition = Record<string, SchemaKeyDefinition>
export type SchemaDefinitionWithShorthand = Record<string, SchemaKeyDefinitionWithShorthand>
export type PartialSchemaDefinitionWithShorthand = Record<
  string,
  PartialSchemaKeyDefinitionWithShorthand
>
export type ResolvedSchemaDefinition = Record<string, StandardSchemaKeyDefinition>

export type AnyClass = new (...args: any[]) => any

export type SupportedTypes =
  | ArrayConstructor
  | BooleanConstructor
  | DateConstructor
  | NumberConstructor
  | StringConstructor
  | ObjectConstructor
  | '___Any___'
  | typeof SimpleSchema.Integer
  | SimpleSchema
  | AnyClass
  | RegExp

export interface ValidationError {
  message?: string
  name: string
  type: string
  value: any
  [prop: string]: any
}

export interface ValidationErrorResult {
  message?: string
  name?: string
  type: string
  value?: any
  [prop: string]: any
}

export interface ValidationOptions {
  /**
   * Allow passing an array of objects to the `validate` method of a SimpleSchema instance?
   * If `false`, an error is thrown for an array.
   * @default true
   */
  allowArray?: boolean
  extendedCustomContext?: Record<string | number | symbol, unknown>
  ignore?: string[]
  keys?: string[]
  modifier?: boolean
  mongoObject?: any
  /**
   * Keep every error for each key rather than only the first one?
   * @default false
   */
  multipleErrorsPerKey?: boolean
  upsert?: boolean
}

export interface FieldInfo<ValueType> {
  isSet: boolean
  operator: string | null
  value: ValueType
}

export interface ParentSchemaContext {
  /** Gets info about a field in the parent schema */
  field: <ValueType>(fieldName: string) => FieldInfo<ValueType>
  /** The key, in the parent schema, of the field that has the subschema */
  key: string
  /** The parent of the parent schema, or `null` if it isn't used as a subschema */
  parentSchema: ParentSchemaContext | null
}

export interface CommonContext {
  field: <ValueType>(fieldName: string) => FieldInfo<ValueType>
  isModifier: boolean
  isSet: boolean
  key: string
  operator: string | null
  parentField: <ValueType>() => FieldInfo<ValueType>
  /** The schema that has this schema as a subschema, or `null` if this isn't a subschema */
  parentSchema: ParentSchemaContext | null
  siblingField: <ValueType>(fieldName: string) => FieldInfo<ValueType>
  value: any
}

export interface AutoValueContext extends CommonContext, CustomAutoValueContext {
  closestSubschemaFieldName: string | null
  genericKey: string
  isInArrayItemObject: boolean
  isInSubObject: boolean
  isUpsert: boolean
  obj: any
  unset: () => void
}

export interface TypeValidatorContext {
  definition: SchemaKeyDefinition
  operator: string | null
  value: any
  valueShouldBeChecked: boolean
}

export interface ValidatorContext extends CommonContext, CustomValidatorContext {
  addValidationErrors: (errors: ValidationError[]) => void
  definition: SchemaKeyDefinition
  field: <ValueType>(fieldName: string) => FieldInfo<ValueType>
  genericKey: string
  isInArrayItemObject: boolean
  isInSubObject: boolean
  obj: any
  validationContext: ValidationContext
  valueShouldBeChecked: boolean
}

export interface DocValidatorContext extends CustomValidatorContext {
  ignoreTypes?: string[]
  isModifier: boolean
  isUpsert: boolean
  keysToValidate?: string[]
  mongoObject?: MongoObject
  obj: any
  schema: SimpleSchema
  validationContext: ValidationContext
}

export type FunctionPropContext = Omit<
  ValidatorContext,
  'addValidationErrors' | 'valueShouldBeChecked'
>

export type DocValidatorFunction = (
  this: DocValidatorContext,
  obj: Record<string, unknown>
) => ValidationError[]
export type ValidatorFunction = (
  this: ValidatorContext
) => void | undefined | boolean | string | ValidationErrorResult

export type ObjectToValidate = Record<string | number | symbol, unknown> | AnyClass
