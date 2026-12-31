import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'
import { toJsonSchema } from '../src/toJsonSchema.js'
import { ValidationError } from '../src/types.js'

function getErrors(
  schema: SimpleSchema,
  obj: Record<string, unknown>,
  options = {}
): ValidationError[] {
  const context = schema.newContext()
  context.validate(obj, options)
  return context.validationErrors()
}

const tooLong = { name: 'a', type: SimpleSchema.ErrorTypes.MAX_STRING, max: 3, value: 'abcd' }
const tooShort = { name: 'a', type: SimpleSchema.ErrorTypes.MIN_STRING, min: 2, value: 'a' }

describe('minLength and maxLength (#322)', function () {
  it('limits the length of a string, with the same errors as min and max', function () {
    for (const definition of [
      { type: String, minLength: 2, maxLength: 3 },
      { type: String, minLength: () => 2, maxLength: () => 3 },
      { type: String, min: 2, max: 3 }
    ]) {
      const schema = new SimpleSchema({ a: definition })
      expect(getErrors(schema, { a: 'ab' })).toEqual([])
      expect(getErrors(schema, { a: 'abc' })).toEqual([])
      expect(getErrors(schema, { a: 'abcd' })).toEqual([tooLong])
      expect(getErrors(schema, { a: 'a' })).toEqual([tooShort])
      expect(getErrors(schema, { $set: { a: 'abcd' } }, { modifier: true })).toEqual([tooLong])
      expect(() => schema.validate({ a: 'abcd' })).toThrow('A cannot exceed 3 characters')
      expect(() => schema.validate({ a: 'a' })).toThrow('A must be at least 2 characters')
    }
  })

  it('supports a limit of 0', function () {
    const schema = new SimpleSchema({ a: { type: String, maxLength: 0 } })
    expect(getErrors(schema, { a: '' })).toEqual([])
    expect(getErrors(schema, { a: 'a' })).toHaveLength(1)
  })

  it('works in array items and oneOf', function () {
    const schema = new SimpleSchema({
      list: { type: Array, optional: true },
      'list.$': { type: String, maxLength: 3 },
      either: {
        type: SimpleSchema.oneOf({ type: String, maxLength: 3 }, { type: Number, max: 10 }),
        optional: true
      }
    })
    expect(getErrors(schema, { list: ['abc'], either: 'abc' })).toEqual([])
    expect(getErrors(schema, { list: ['abcd'] })).toHaveLength(1)
    expect(getErrors(schema, { either: 'abcd' })).toHaveLength(1)
    expect(getErrors(schema, { either: 11 })).toHaveLength(1)
  })

  it('can replace max when extending', function () {
    const schema = new SimpleSchema({ a: { type: String, max: 10 } })
    expect(() => schema.clone().extend({ a: { maxLength: 3 } })).toThrow('cannot both be set')
    const extended = schema.clone().extend({ a: { max: undefined, maxLength: 3 } })
    expect(getErrors(extended, { a: 'abcd' })).toEqual([tooLong])
  })

  it('is included in the JSON Schema', function () {
    const expected = { type: 'string', minLength: 2, maxLength: 3 }
    expect(
      toJsonSchema(
        new SimpleSchema({
          a: { type: String, minLength: 2, maxLength: 3 },
          b: { type: String, min: 2, max: 3 },
          c: { type: String, minLength: () => 2 }
        })
      ).properties
    ).toMatchObject({ a: expected, b: expected, c: { type: 'string' } })
  })

  it('works if an app had already added the option', function () {
    SimpleSchema.extendOptions(['maxLength'])
    const schema = new SimpleSchema({ a: { type: String, maxLength: 3 } })
    expect(schema.get('a', 'maxLength')).toBe(3)
    expect(getErrors(schema, { a: 'abcd' })).toEqual([tooLong])
  })

  it('throws an error if it cannot be used', function () {
    expect(() => new SimpleSchema({ a: { type: Number, maxLength: 3 } })).toThrow(
      'Invalid definition for a field: "maxLength" is supported only when "type" is String'
    )
    expect(() => new SimpleSchema({ a: { type: Array, minLength: 3 }, 'a.$': String })).toThrow(
      '"minLength" is supported only when "type" is String'
    )
    expect(() => new SimpleSchema({ a: { type: String, min: 1, minLength: 3 } })).toThrow(
      'Invalid definition for a field: "min" and "minLength" cannot both be set'
    )
    expect(() => new SimpleSchema({ a: { type: String, min: 1, maxLength: 3 } })).not.toThrow()
  })
})
