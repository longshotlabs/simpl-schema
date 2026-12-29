import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'
import { toJsonSchema } from '../src/toJsonSchema.js'

describe('blackbox arrays', function () {
  const schema = new SimpleSchema({
    points: { type: Array, blackbox: true, optional: true, maxCount: 3 },
    sub: {
      type: new SimpleSchema({ list: { type: Array, blackbox: true } }),
      optional: true
    }
  })
  const items = [[1, 2], { a: ' x ', b: [''] }, null]

  it('validates the array but not its items', function () {
    const context = schema.newContext()
    expect(context.validate({ points: items, sub: { list: items } })).toBe(true)
    expect(context.validate({ points: 'a' })).toBe(false)
    expect(context.validationErrors()[0].type).toBe('expectedType')
    expect(context.validate({ points: [1, 2, 3, 4] })).toBe(false)
    expect(context.validationErrors()[0].type).toBe('maxCount')
    expect(context.validate({ sub: {} })).toBe(false)
  })

  it('validates modifiers', function () {
    const context = schema.newContext()
    const isValid = (modifier: object): boolean => context.validate(modifier, { modifier: true })
    expect(isValid({ $set: { points: items } })).toBe(true)
    expect(isValid({ $set: { 'points.0': { a: 1 }, 'points.1.b': 2 } })).toBe(true)
    expect(isValid({ $push: { points: { a: 1 } } })).toBe(true)
    expect(isValid({ $push: { points: { $each: items } } })).toBe(true)
  })

  it('does not clean items', function () {
    const options = { removeNullsFromArrays: true }
    expect(schema.clean({ points: items, sub: { list: items }, extra: 1 }, options)).toEqual({
      points: items,
      sub: { list: items }
    })
    for (const modifier of [
      { $set: { points: items } },
      { $set: { 'points.0': ' a ' } },
      { $push: { points: ' a ' } },
      { $push: { points: { $each: items } } }
    ]) {
      expect(schema.clean(modifier, options)).toEqual(modifier)
    }
    expect(schema.clean({ points: 1 })).toEqual({ points: [1] })
  })

  it('still requires an item definition for other arrays', function () {
    expect(() => new SimpleSchema({ a: Array })).toThrow('does not include a "a.$" definition')
  })

  it('still does not allow arrays for blackbox objects', function () {
    const objectSchema = new SimpleSchema({ a: { type: Object, blackbox: true } })
    expect(objectSchema.allowsKey('a.$')).toBe(false)
    expect(objectSchema.keyIsInBlackBoxArray('a.b')).toBe(false)
  })

  it('converts to JSON Schema', function () {
    expect(toJsonSchema(schema).properties?.points).toEqual({ type: 'array', maxItems: 3 })
  })

  it('keeps array items when the type is SimpleSchema.Any', function () {
    const anySchema = new SimpleSchema({ any: SimpleSchema.Any })
    expect(anySchema.clean({ any: items })).toEqual({ any: items })
    expect(anySchema.clean({ $push: { any: ' a ' } })).toEqual({ $push: { any: ' a ' } })
    expect(anySchema.newContext().validate({ any: items })).toBe(true)
  })
})
