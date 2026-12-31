import { runInNewContext } from 'node:vm'

import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'

describe('objects from another context (#352)', function () {
  it('can be used to create a schema', function () {
    const result = runInNewContext(
      'new SimpleSchema({ test: { type: Boolean, defaultValue: true } }).clean(obj)',
      { SimpleSchema, obj: {} }
    )
    expect(result).toEqual({ test: true })
  })

  it('can be cleaned and validated', function () {
    const schema = new SimpleSchema({
      a: { type: Object, optional: true },
      'a.x': { type: Number, defaultValue: 3 },
      'a.y': { type: Number, optional: true },
      list: { type: Array, optional: true },
      'list.$': Object,
      'list.$.z': String
    })

    // Convert to JSON because objects from another context are never equal
    const clean = (code: string): unknown =>
      JSON.parse(JSON.stringify(schema.clean(runInNewContext(`(${code})`))))
    expect(clean("{ a: { y: '1', other: 1 }, list: [{ z: 5 }] }")).toEqual({
      a: { x: 3, y: 1 },
      list: [{ z: '5' }]
    })
    expect(clean("{ $set: { a: { y: '1' } } }")).toEqual({ $set: { a: { x: 3, y: 1 } } })

    const context = schema.newContext()
    context.validate(runInNewContext("({ a: { x: 'bad' }, list: [{ z: 'a' }, {}] })"))
    expect(context.validationErrors().map(({ name, type }) => [name, type])).toEqual([
      ['a.x', 'expectedType'],
      ['list.1.z', 'required']
    ])
  })
})
