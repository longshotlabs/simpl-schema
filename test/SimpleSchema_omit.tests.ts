import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'

describe('SimpleSchema', function () {
  it('omit', function () {
    const schema = new SimpleSchema({
      foo: { type: Object },
      'foo.bar': { type: String },
      fooArray: { type: Array },
      'fooArray.$': { type: Object },
      'fooArray.$.bar': { type: String }
    })

    let newSchema = schema.omit('foo')
    expect(Object.keys(newSchema.schema())).toEqual(['fooArray', 'fooArray.$', 'fooArray.$.bar'])

    newSchema = schema.omit('fooArray')
    expect(Object.keys(newSchema.schema())).toEqual(['foo', 'foo.bar'])

    newSchema = schema.omit('foo', 'fooArray')
    expect(Object.keys(newSchema.schema())).toEqual([])

    newSchema = schema.omit('blah')
    expect(Object.keys(newSchema.schema())).toEqual([
      'foo',
      'foo.bar',
      'fooArray',
      'fooArray.$',
      'fooArray.$.bar'
    ])
  })

  it('can omit keys in subschemas', function () {
    const sub = new SimpleSchema({ a: String, b: String })
    const schema = new SimpleSchema({ base: String, sub, list: Array, 'list.$': sub })

    const omitted = schema.omit('base', 'sub.a', 'list.$.b')
    expect(Object.keys(omitted.mergedSchema())).toEqual([
      'sub',
      'sub.b',
      'list',
      'list.$',
      'list.$.a'
    ])
    expect(sub.objectKeys()).toEqual(['a', 'b'])
    expect(Object.keys(schema.omit('sub.nope').mergedSchema())).toEqual(
      Object.keys(schema.mergedSchema())
    )
  })
})
