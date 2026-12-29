import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'

describe('SimpleSchema', function () {
  it('pick', function () {
    const schema = new SimpleSchema({
      foo: { type: Object },
      'foo.bar': { type: String },
      fooArray: { type: Array },
      'fooArray.$': { type: Object },
      'fooArray.$.bar': { type: String }
    })

    let newSchema = schema.pick('foo')
    expect(Object.keys(newSchema.schema())).toEqual(['foo', 'foo.bar'])

    newSchema = schema.pick('fooArray')
    expect(Object.keys(newSchema.schema())).toEqual(['fooArray', 'fooArray.$', 'fooArray.$.bar'])

    newSchema = schema.pick('foo', 'fooArray')
    expect(Object.keys(newSchema.schema())).toEqual([
      'foo',
      'foo.bar',
      'fooArray',
      'fooArray.$',
      'fooArray.$.bar'
    ])

    newSchema = schema.pick('blah')
    expect(Object.keys(newSchema.schema())).toEqual([])
  })

  it('includes the ancestors of a nested key but not its siblings', () => {
    const schema = new SimpleSchema({
      level1: { type: Object, optional: true },
      'level1.level2': Boolean,
      'level1.other': String,
      list: Array,
      'list.$': Object,
      'list.$.a': String,
      'list.$.b': String
    })

    const picked = schema.pick('level1.level2', 'list.$.b')
    expect(Object.keys(picked.schema())).toEqual([
      'level1',
      'level1.level2',
      'list',
      'list.$',
      'list.$.b'
    ])
    // Ancestors keep their own definition
    expect(picked.get('level1', 'optional')).toBe(true)
  })

  it('ignores a nested key that does not exist', () => {
    const schema = new SimpleSchema({
      a: Object,
      'a.b': String,
      sub: new SimpleSchema({ c: String })
    })
    expect(Object.keys(schema.pick('a.nope', 'sub.nope').schema())).toEqual([])
  })

  it('can pick keys in subschemas', () => {
    const address = new SimpleSchema({ city: String, street: String, zip: String })
    const schema = new SimpleSchema({
      firstName: String,
      lastName: String,
      address: { type: address, optional: true },
      others: Array,
      'others.$': address
    })

    const picked = schema.pick('lastName', 'address.city', 'others.$.zip')
    expect(Object.keys(picked.mergedSchema())).toEqual([
      'lastName',
      'address',
      'address.city',
      'others',
      'others.$',
      'others.$.zip'
    ])
    expect(picked.get('address', 'optional')).toBe(true)
    expect(picked.newContext().validate({ lastName: 'a', others: [{ zip: '1' }] })).toBe(true)

    // Does not change the original
    expect(address.objectKeys()).toEqual(['city', 'street', 'zip'])
    expect(Object.keys(schema.pick('address', 'address.city').mergedSchema())).toEqual([
      'address',
      'address.city',
      'address.street',
      'address.zip'
    ])
  })

  it('can pick keys in deeply nested and oneOf subschemas', () => {
    const inner = new SimpleSchema({ x: String, y: String })
    const schema = new SimpleSchema({
      outer: new SimpleSchema({ inner, z: String }),
      either: SimpleSchema.oneOf(inner, new SimpleSchema({ q: String }), String)
    })

    const picked = schema.pick('outer.inner.x', 'either.y')
    expect(Object.keys(picked.mergedSchema())).toEqual([
      'outer',
      'outer.inner',
      'outer.inner.x',
      'either',
      'either.y'
    ])
    expect(picked.schema('either')?.type.definitions).toHaveLength(2)
  })
})
