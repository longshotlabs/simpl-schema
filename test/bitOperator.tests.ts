import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'

class Long {
  value: number

  constructor(value: number) {
    this.value = value
  }
}

const schema = new SimpleSchema({
  any: { type: SimpleSchema.Any, optional: true },
  data: { type: Object, blackbox: true, optional: true },
  flags: { type: SimpleSchema.Integer, allowedValues: [1, 2], max: 2 },
  list: { type: Array, optional: true },
  'list.$': Number,
  long: { type: Long, optional: true },
  name: { type: String, optional: true },
  object: { type: Object, optional: true },
  'object.flags': { type: Number, optional: true },
  oneOf: { type: SimpleSchema.oneOf(String, SimpleSchema.Integer), optional: true },
  sub: { type: new SimpleSchema({ flags: Number }), optional: true }
})

function getErrors($bit: unknown): string[] {
  const context = schema.newContext()
  context.validate({ $bit }, { modifier: true })
  return context.validationErrors().map(({ name, type }) => `${name} ${type}`)
}

describe('$bit operator (#346)', function () {
  for (const $bit of [
    { flags: { and: 5 } },
    { flags: { or: 5 } },
    { flags: { xor: -5 } },
    { flags: { and: 1, or: 4 } },
    { flags: { or: 1 }, 'object.flags': { or: 1 } },
    { 'sub.flags': { or: 1 } },
    { 'list.0': { or: 1 } },
    { 'list.$': { or: 1 } },
    { 'list.$[]': { or: 1 } },
    { oneOf: { or: 1 } },
    { any: { or: 1 } },
    { 'data.flags': { or: 1 } },
    { long: { or: new Long(1) } }
  ]) {
    it(`cleaning keeps and validation allows ${JSON.stringify($bit)}`, function () {
      expect(schema.clean({ $bit })).toEqual({ $bit })
      expect(getErrors($bit)).toEqual([])

      const modifier = { $bit }
      schema.validator({ clean: true, modifier: true })(modifier)
      expect(modifier).toEqual({ $bit })
    })
  }

  it('cleaning removes fields and operations that are not allowed', function () {
    expect(
      schema.clean({
        $bit: {
          extra: { or: 1 },
          flags: { nor: 1, or: 1 },
          name: { nor: 1 },
          'object.extra': { or: 1 }
        }
      })
    ).toEqual({ $bit: { flags: { or: 1 } } })
    expect(schema.clean({ $bit: { extra: { or: 1 } }, $set: { flags: 1 } })).toEqual({
      $set: { flags: 1 }
    })

    const unfiltered = { $bit: { extra: { or: 1 }, flags: { nor: 1 } } }
    expect(schema.clean(unfiltered, { filter: false })).toEqual(unfiltered)
  })

  it('cleaning converts strings to numbers', function () {
    const modifier = { $bit: { flags: { or: '5' }, name: { or: '5' }, oneOf: { or: '5' } } }
    expect(schema.clean(modifier)).toEqual({
      $bit: { flags: { or: 5 }, name: { or: '5' }, oneOf: { or: 5 } }
    })
    expect(schema.clean(modifier, { autoConvert: false })).toEqual(modifier)
  })

  it('validation fails for incorrect values', function () {
    for (const value of [5, {}, { nor: 1 }, { nor: 1, or: 1 }, { or: 1.5 }, { or: '1' }, [1]]) {
      expect(getErrors({ flags: value })).toEqual(['flags expectedType'])
    }
    expect(getErrors({ flags: { or: null } })).toEqual(['flags expectedType'])
    expect(getErrors({ flags: null })).toEqual(['flags required'])
  })

  it('validation fails for fields that are not integers', function () {
    for (const key of ['list', 'long', 'name', 'object', 'sub']) {
      expect(getErrors({ [key]: { or: 1 } })).toEqual([`${key} expectedType`])
    }
    expect(getErrors({ extra: { or: 1 } })).toEqual(['extra keyNotInSchema'])
  })

  it('has a useful error message', function () {
    const context = schema.newContext()
    context.validate({ $bit: { flags: { or: 'a' } } }, { modifier: true })
    expect(context.keyErrorMessage('flags')).toBe('Flags must be of type Integer')
  })

  it('passes the operations to custom validators', function () {
    const calls: unknown[] = []
    const customSchema = new SimpleSchema({
      flags: {
        type: Number,
        custom() {
          calls.push([this.operator, this.value])
        }
      }
    })
    customSchema.newContext().validate({ $bit: { flags: { or: 1 } } }, { modifier: true })
    expect(calls).toEqual([['$bit', { or: 1 }]])
  })
})
