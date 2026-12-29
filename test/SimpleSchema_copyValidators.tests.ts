import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'

function getSchema(): SimpleSchema {
  const schema = new SimpleSchema({ a: String, b: Object, 'b.c': String })
  schema.addValidator(function () {
    return this.value === 'bad' ? 'badValue' : undefined
  })
  schema.addDocValidator((obj) =>
    obj.a === 'badDoc' ? [{ name: 'a', type: 'badDoc', value: obj.a }] : []
  )
  return schema
}

function errorTypes(schema: SimpleSchema, obj: Record<string, unknown>): string[] {
  const context = schema.newContext()
  context.validate(obj)
  return context.validationErrors().map(({ type }) => type)
}

describe('SimpleSchema - validators on copied schemas', function () {
  const copies: Array<[string, (schema: SimpleSchema) => SimpleSchema]> = [
    ['pick', (schema) => schema.pick('a')],
    ['omit', (schema) => schema.omit('b')]
  ]
  for (const [name, copy] of copies) {
    it(`${name} keeps validators and doc validators`, function () {
      const copied = copy(getSchema())
      expect(errorTypes(copied, { a: 'bad' })).toEqual(['badValue'])
      expect(errorTypes(copied, { a: 'badDoc' })).toEqual(['badDoc'])
      expect(errorTypes(copied, { a: 'good' })).toEqual([])
    })
  }

  it('clone keeps validators, and later additions do not affect the original', function () {
    const original = getSchema()
    const copied = original.clone()
    expect(errorTypes(copied, { a: 'badDoc', b: { c: 'bad' } })).toEqual(['badValue', 'badDoc'])

    copied.addDocValidator(() => [{ name: 'a', type: 'always', value: null }])
    expect(errorTypes(original, { a: 'good', b: { c: 'good' } })).toEqual([])
  })

  it('getObjectSchema does not inherit doc validators written for the whole document', function () {
    const schema = new SimpleSchema({ a: String, b: Object, 'b.a': String })
    schema.addDocValidator(() => [{ name: 'a', type: 'always', value: null }])
    expect(errorTypes(schema.getObjectSchema('b'), { a: 'x' })).toEqual([])
  })
})
