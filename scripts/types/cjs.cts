// Checks the types that a CommonJS project gets from the built package
import simplSchema = require('simpl-schema')

declare module 'simpl-schema' {
  interface SchemaKeyDefinitionBase {
    customOption?: string
  }
}

const SimpleSchema = simplSchema.default
const schema = new SimpleSchema({ name: { type: String, customOption: 'a' } })
const errors: simplSchema.ValidationError[] = schema.newContext().validationErrors()
simplSchema.toJsonSchema(schema)

// @ts-expect-error This fails if the types are missing because everything is `any`
const invalid = new SimpleSchema({ name: { type: String, customOption: 1 } })

export = { errors, invalid }
