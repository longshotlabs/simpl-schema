import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'
import { toJsonSchema } from '../src/toJsonSchema.js'
import { SimpleSchemaOptions } from '../src/types.js'

const strictFields = {
  name: { type: String, optional: true },
  nested: { type: Object, optional: true },
  'nested.count': { type: Number, optional: true }
}

const itemSchema = new SimpleSchema({
  id: Number,
  tags: { type: Array, optional: true },
  'tags.$': String
})

const anything = new SimpleSchema(strictFields, { additionalProperties: true })
const strings = new SimpleSchema(strictFields, { additionalProperties: { type: String, min: 2 } })
const items = new SimpleSchema(strictFields, { additionalProperties: [itemSchema] })

function getErrors(schema: SimpleSchema, obj: Record<string, unknown>): string[] {
  const context = schema.newContext()
  context.validate(obj, { modifier: Object.keys(obj)[0].startsWith('$') })
  return context.validationErrors().map(({ name, type }) => `${name} ${type}`)
}

function getJsonSchemaOption(
  additionalProperties: SimpleSchemaOptions['additionalProperties']
): unknown {
  return toJsonSchema(new SimpleSchema({}, { additionalProperties })).additionalProperties
}

describe('additionalProperties option (#234)', function () {
  it('does not allow additional properties by default', function () {
    for (const options of [{}, { additionalProperties: false }]) {
      const schema = new SimpleSchema(strictFields, options)
      expect(schema.clean({ extra: 1, name: 'a' })).toEqual({ name: 'a' })
      expect(getErrors(schema, { extra: 1 })).toEqual(['extra keyNotInSchema'])
      expect(schema.allowsKey('extra')).toBe(false)
    }
  })

  describe('true', function () {
    for (const obj of [
      { extra: 1 },
      { extra: { a: ' b ', c: '', d: null, e: undefined } },
      { extra: [1, ['a'], { b: undefined }] },
      { 5: 'a' },
      { $set: { extra: 1 } },
      { $set: { 'extra.a.0': { b: 1 } } },
      { $set: { 'extra.0': { b: { c: undefined } } } },
      { $push: { extra: { a: 1 } } },
      { $push: { extra: { $each: [1, 2] } } },
      { $inc: { extra: 1 } },
      { $rename: { extra: 'other' } }
    ]) {
      it(`allows and does not change ${JSON.stringify(obj)}`, function () {
        expect(anything.clean(obj)).toStrictEqual(obj)
        expect(getErrors(anything, obj)).toEqual([])
      })
    }

    it('still cleans and validates the fields that are in the schema', function () {
      expect(anything.clean({ extra: 1, name: 5 })).toEqual({ extra: 1, name: '5' })
      expect(getErrors(anything, { extra: 1, name: 5 })).toEqual(['name expectedType'])
    })

    it('does not affect nested objects', function () {
      const doc = { extra: 1, nested: { count: 1, extra: 1 } }
      expect(anything.clean(doc)).toEqual({ extra: 1, nested: { count: 1 } })
      expect(getErrors(anything, doc)).toEqual(['nested.extra keyNotInSchema'])
      expect(getErrors(anything, { $set: { 'nested.extra': 1 } })).toEqual([
        'nested.extra keyNotInSchema'
      ])
      expect(getErrors(anything, { $rename: { extra: 'nested.extra' } })).toEqual([
        'nested.extra keyNotInSchema'
      ])
    })

    it('supports objects that contain themselves', function () {
      const extra: Record<string, unknown> = {}
      extra.self = extra
      const { extra: cleaned }: any = anything.clean({ extra: [extra] })
      expect(cleaned[0].self).toBe(cleaned[0])
      expect(anything.newContext().validate({ extra })).toBe(true)
    })
  })

  describe('definition', function () {
    it('cleans and validates additional properties', function () {
      expect(strings.clean({ extra: 12 })).toEqual({ extra: '12' })
      expect(getErrors(strings, { extra: 'ab' })).toEqual([])
      expect(getErrors(strings, { extra: 'a', other: 1 })).toEqual([
        'extra minString',
        'other expectedType'
      ])
      expect(getErrors(strings, { $set: { extra: 'a' } })).toEqual(['extra minString'])
      expect(getErrors(strings, { $set: { 'extra.a': 'ab' } })).toEqual(['extra.a keyNotInSchema'])
    })

    it('uses the property name for the label', function () {
      const context = strings.newContext()
      context.validate({ zipCode: 'a' })
      expect(context.keyErrorMessage('zipCode')).toBe('Zip code must be at least 2 characters')
      expect(items.label('homeAddresses.0')).toBe('Home addresses')

      const labeled = new SimpleSchema(
        {},
        { additionalProperties: { type: String, label: 'Custom' } }
      )
      expect(labeled.label('zipCode')).toBe('Custom')
    })

    it('supports arrays and subschemas', function () {
      expect(items.clean({ extra: [{ bad: 1, id: '1', tags: [2] }] })).toEqual({
        extra: [{ id: 1, tags: ['2'] }]
      })
      expect(getErrors(items, { extra: [{ id: 1 }, { bad: 1 }] })).toEqual([
        'extra.1.bad keyNotInSchema',
        'extra.1.id required'
      ])
      expect(getErrors(items, { $push: { extra: { id: 'a' } } })).toEqual([
        'extra.0.id expectedType'
      ])
      expect(getErrors(items, { $set: { 'extra.0.tags.0': 1 } })).toEqual([
        'extra.0.tags.0 expectedType'
      ])
    })

    it('passes the key to custom validators and gives subschemas their parent', function () {
      const calls: unknown[] = []
      const schema = new SimpleSchema(
        { name: String },
        {
          additionalProperties: new SimpleSchema({
            a: {
              type: Number,
              custom() {
                calls.push([
                  this.key,
                  this.parentSchema?.key,
                  this.parentSchema?.field('name').value
                ])
              }
            }
          })
        }
      )
      schema.newContext().validate({ extra: { a: 1 }, name: 'b' })
      schema.newContext().validate({ $set: { 'extra.a': 1, name: 'b' } }, { modifier: true })
      expect(calls).toEqual([
        ['a', 'extra', 'b'],
        ['extra.a', 'extra', 'b']
      ])
    })

    it('throws an error for definitions that cannot work', function () {
      for (const definition of [
        { type: String, required: true },
        { type: String, optional: false }
      ]) {
        expect(() => new SimpleSchema({}, { additionalProperties: definition })).toThrow('required')
      }
      for (const definition of [
        { type: String, defaultValue: 'a' },
        { type: String, autoValue: () => 'a' },
        new SimpleSchema({ a: { type: String, defaultValue: 'a' } })
      ]) {
        expect(() => new SimpleSchema({}, { additionalProperties: definition })).toThrow(
          '"autoValue" or "defaultValue"'
        )
      }
    })
  })

  it('works in subschemas', function () {
    const open = new SimpleSchema({ count: Number }, { additionalProperties: true })
    const schema = new SimpleSchema({ list: [open], object: open })
    const doc = {
      extra: 1,
      list: [{ 7: 'a', count: 1 }],
      object: { count: 1, extra: { a: ' b ' } }
    }
    const { extra: _extra, ...cleaned } = doc
    expect(schema.clean(doc)).toEqual(cleaned)
    expect(getErrors(schema, doc)).toEqual(['extra keyNotInSchema'])
    expect(getErrors(schema, { $set: { 'list.0.extra.a': 1, 'object.extra': 1 } })).toEqual([])
    expect(getErrors(schema, { list: [], object: { extra: 1 } })).toEqual(['object.count required'])
  })

  it('does not allow names that start with $ or that are unsafe', function () {
    expect(() => anything.validate({ $set: { extra: 1 } })).toThrow('modifier option')
    expect(anything.clean({ $set: { nested: { extra: 1 } } })).toEqual({})

    const parent = new SimpleSchema({ object: anything })
    expect(getErrors(parent, { object: { $extra: 1 } })).toEqual(['object.$extra keyNotInSchema'])

    for (const name of ['__proto__', 'constructor']) {
      const doc = JSON.parse(`{"${name}":{"a":1}}`)
      expect(getErrors(anything, doc)).toEqual([`${name} keyNotInSchema`])
      expect(Reflect.ownKeys(anything.clean(doc))).toEqual([])
    }
  })

  it('has an effect only where it was set when getting information about keys', function () {
    expect(anything.objectKeys()).toEqual(['name', 'nested'])
    expect(
      ['extra', 'extra.a', 'nested.extra', '$set'].map((key) => anything.allowsKey(key))
    ).toEqual([true, true, false, false])
    expect(anything.getObjectSchema('nested').allowsKey('extra')).toBe(false)
    expect(new SimpleSchema({ a: anything }).getObjectSchema('a').allowsKey('extra')).toBe(true)
    expect(strings.getQuickTypeForKey('extra')).toBe('string')
  })

  it('is kept or changed when copying and extending', function () {
    for (const copy of [anything.clone(), anything.pick('name'), anything.omit('name')]) {
      expect(copy.allowsKey('extra')).toBe(true)
    }
    expect(anything.clone().extend({ other: String }).allowsKey('extra')).toBe(true)
    expect(anything.clone().extend({}, { additionalProperties: false }).allowsKey('extra')).toBe(
      false
    )
    expect(new SimpleSchema(strictFields).extend(anything).allowsKey('extra')).toBe(true)
  })

  it('is included in JSON Schema', function () {
    expect(getJsonSchemaOption(false)).toBe(false)
    expect(getJsonSchemaOption(true)).toBe(true)
    expect(getJsonSchemaOption({ type: String, min: 2 })).toEqual({ minLength: 2, type: 'string' })
    expect(getJsonSchemaOption([Number])).toEqual({ items: { type: 'number' }, type: 'array' })
    expect(toJsonSchema(new SimpleSchema({ a: anything })).properties?.a).toMatchObject({
      additionalProperties: true,
      properties: { nested: { additionalProperties: false } }
    })
  })
})
