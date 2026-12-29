// Checks the types that an ESM project gets from the built package
import SimpleSchema, { toJsonSchema, type ValidationError } from 'simpl-schema'

declare module 'simpl-schema' {
  interface SchemaKeyDefinitionBase {
    customOption?: string
  }
}

const schema = new SimpleSchema({ name: { type: String, customOption: 'a' } })
export const errors: ValidationError[] = schema.newContext().validationErrors()
toJsonSchema(schema)

// @ts-expect-error This fails if the types are missing because everything is `any`
export const invalid = new SimpleSchema({ name: { type: String, customOption: 1 } })
