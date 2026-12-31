import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'

function getKeys(schema: SimpleSchema): string[] {
  return Object.keys(schema.mergedSchema())
}

describe('SimpleSchema - pickInNewOrder (#418)', function () {
  it('uses the order of the arguments', function () {
    const schema = new SimpleSchema({ field1: String, field2: String, field3: String })

    const picked = schema.pickInNewOrder('field3', 'field1')
    expect(getKeys(picked)).toEqual(['field3', 'field1'])
    expect(picked.objectKeys()).toEqual(['field3', 'field1'])

    // These do not change
    expect(getKeys(schema.pick('field3', 'field1'))).toEqual(['field1', 'field3'])
    expect(getKeys(schema)).toEqual(['field1', 'field2', 'field3'])
  })

  it('ignores keys that do not exist and duplicates', function () {
    const schema = new SimpleSchema({ a: String, b: String, ab: String })
    expect(getKeys(schema.pickInNewOrder('nope', 'b', 'a.nope', 'a', 'b'))).toEqual(['b', 'a'])
    expect(getKeys(schema.pickInNewOrder())).toEqual([])
  })

  it('keeps everything under an object or array in its original order', function () {
    const schema = new SimpleSchema({
      a: String,
      obj: Object,
      'obj.x': String,
      'obj.y': String,
      list: Array,
      'list.$': Object,
      'list.$.z': String
    })
    expect(getKeys(schema.pickInNewOrder('list', 'obj', 'a'))).toEqual([
      'list',
      'list.$',
      'list.$.z',
      'obj',
      'obj.x',
      'obj.y',
      'a'
    ])
  })

  it('orders nested keys and includes their ancestors first', function () {
    const schema = new SimpleSchema({
      a: String,
      obj: { type: Object, optional: true },
      'obj.x': String,
      'obj.y': String,
      'obj.z': String
    })
    const picked = schema.pickInNewOrder('obj.z', 'a', 'obj.x')
    expect(getKeys(picked)).toEqual(['obj', 'obj.z', 'a', 'obj.x'])
    expect(picked.objectKeys()).toEqual(['obj', 'a'])
    expect(picked.objectKeys('obj')).toEqual(['z', 'x'])
    expect(picked.get('obj', 'optional')).toBe(true)

    // One nested key first, and then the others
    expect(schema.pickInNewOrder('obj.z', 'obj').objectKeys('obj')).toEqual(['z', 'x', 'y'])
  })

  it('orders keys in subschemas', function () {
    const address = new SimpleSchema({ city: String, street: String, zip: String })
    const schema = new SimpleSchema({ name: String, address, others: Array, 'others.$': address })
    expect(
      getKeys(schema.pickInNewOrder('others.$.zip', 'others.$.city', 'address.street', 'name'))
    ).toEqual([
      'others',
      'others.$',
      'others.$.zip',
      'others.$.city',
      'address',
      'address.street',
      'name'
    ])
    expect(address.objectKeys()).toEqual(['city', 'street', 'zip'])
  })

  it('works with a subschema that does not have pickInNewOrder', function () {
    const address = new SimpleSchema({ city: String, street: String, zip: String })
    // @ts-expect-error Simulate a subschema from an older version
    address.pickInNewOrder = undefined
    const schema = new SimpleSchema({ name: String, address })
    expect(getKeys(schema.pickInNewOrder('address.zip', 'address.city', 'name'))).toEqual([
      'address',
      'address.city',
      'address.zip',
      'name'
    ])
  })

  it('keeps options and validators', function () {
    const schema = new SimpleSchema(
      { a: String, b: String },
      { getErrorMessage: () => 'custom message' }
    )
    schema.addValidator(function () {
      return this.value === 'bad' ? 'bad' : undefined
    })
    const picked = schema.pickInNewOrder('b', 'a')
    expect(() => picked.validate({ a: 'a', b: 'bad' })).toThrow('custom message')
    expect(() => picked.validate({ a: 'a', b: 'b' })).not.toThrow()
  })
})
