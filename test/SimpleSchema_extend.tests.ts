import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'
import expectErrorOfTypeLength from './helpers/expectErrorOfTypeLength.js'

const getSchemas = (): { base: SimpleSchema; sub: SimpleSchema } => {
  const sub = new SimpleSchema({ bar: { type: Boolean, optional: true } })
  const base = new SimpleSchema({
    foo: sub,
    list: { type: Array, optional: true },
    'list.$': sub
  })
  return { base, sub }
}

describe('SimpleSchema - Extend Schema', function () {
  it('supports extending with no type', function () {
    const schema = new SimpleSchema({
      name: {
        type: String,
        min: 5
      }
    })
    schema.extend({
      name: {
        max: 15
      }
    })
    expect(schema.get('name', 'max')).toBe(15)
  })

  it('updates blackbox keys after extending', function () {
    const schema = new SimpleSchema({
      apple: {
        type: Object,
        blackbox: true
      },
      pear: new SimpleSchema({
        info: {
          type: Object,
          blackbox: true
        }
      })
    })

    schema.extend({
      pear: String
    })

    expect(schema.blackboxKeys()).toEqual(['apple'])
  })

  it('works for plain objects', function () {
    const schema = new SimpleSchema({
      firstName: {
        type: String,
        label: 'First name',
        optional: false
      },
      lastName: {
        type: String,
        label: 'Last name',
        optional: false
      }
    })

    schema.extend({
      firstName: {
        optional: true
      }
    })

    expect(schema.schema()).toEqual({
      firstName: {
        type: SimpleSchema.oneOf(String),
        label: 'First name',
        optional: true
      },
      lastName: {
        type: SimpleSchema.oneOf(String),
        label: 'Last name',
        optional: false
      }
    })
  })

  it('works for another SimpleSchema instance and copies validators', function () {
    const schema1 = new SimpleSchema({
      firstName: {
        type: String,
        label: 'First name',
        optional: false
      },
      lastName: {
        type: String,
        label: 'Last name',
        optional: false
      }
    })

    const schema2 = new SimpleSchema({
      age: {
        type: Number,
        label: 'Age'
      }
    })
    schema2.addValidator(() => {})
    schema2.addDocValidator(() => [])

    expect(schema1.schema()).toEqual({
      firstName: {
        type: SimpleSchema.oneOf(String),
        label: 'First name',
        optional: false
      },
      lastName: {
        type: SimpleSchema.oneOf(String),
        label: 'Last name',
        optional: false
      }
    })
    // @ts-expect-error
    expect(schema1._validators.length).toBe(0)
    // @ts-expect-error
    expect(schema1._docValidators.length).toBe(0)

    schema1.extend(schema2)

    expect(schema1.schema()).toEqual({
      firstName: {
        type: SimpleSchema.oneOf(String),
        label: 'First name',
        optional: false
      },
      lastName: {
        type: SimpleSchema.oneOf(String),
        label: 'Last name',
        optional: false
      },
      age: {
        type: SimpleSchema.oneOf(Number),
        label: 'Age',
        optional: false
      }
    })
    // @ts-expect-error
    expect(schema1._validators.length).toBe(1)
    // @ts-expect-error
    expect(schema1._docValidators.length).toBe(1)
  })

  it('keeps both min and max', function () {
    const schema = new SimpleSchema({
      name: {
        type: String,
        min: 5
      }
    })
    schema.extend({
      name: {
        type: String,
        max: 15
      }
    })

    // @ts-expect-error
    expect(schema._schema.name.type.definitions[0].min).toBe(5)
    // @ts-expect-error
    expect(schema._schema.name.type.definitions[0].max).toBe(15)
  })

  it('does not mutate a schema that is passed to extend', function () {
    const itemSchema = new SimpleSchema({
      _id: String
    })
    const mainSchema = new SimpleSchema({
      items: Array,
      'items.$': itemSchema
    })

    const item2Schema = new SimpleSchema({
      blah: String
    })
    const main2Schema = new SimpleSchema({
      items: Array,
      'items.$': item2Schema
    })

    new SimpleSchema({}).extend(mainSchema).extend(main2Schema)

    // @ts-expect-error
    expect(mainSchema._schema['items.$'].type.definitions[0].type._schemaKeys).toEqual(['_id'])
  })

  it('can extend array definition only, without array item definition', function () {
    const schema = new SimpleSchema({
      myArray: {
        type: Array
      },
      'myArray.$': {
        type: String,
        allowedValues: ['foo', 'bar']
      }
    })

    // @ts-expect-error
    expect(schema._schema.myArray.type.definitions[0].minCount).toBe(undefined)

    schema.extend({
      myArray: {
        minCount: 1
      }
    })

    // @ts-expect-error
    expect(schema._schema.myArray.type.definitions[0].minCount).toBe(1)
  })

  it('tests requiredness on fields added through extension', function () {
    const subitemSchema = new SimpleSchema({
      name: String
    })

    const itemSchema = new SimpleSchema({
      name: String,
      subitems: {
        type: Array,
        optional: true
      },
      'subitems.$': {
        type: subitemSchema
      }
    })

    const schema = new SimpleSchema({
      name: String,
      items: {
        type: Array,
        optional: true
      },
      'items.$': {
        type: itemSchema
      }
    })

    subitemSchema.extend({
      other: String
    })

    expectErrorOfTypeLength(SimpleSchema.ErrorTypes.REQUIRED, schema, {
      name: 'foo',
      items: [
        {
          name: 'foo',
          subitems: [
            {
              name: 'foo'
            }
          ]
        }
      ]
    }).toBe(1)
  })

  it('gets correct objectKeys from extended subschemas', function () {
    const itemSchema = new SimpleSchema({
      name: String
    })

    const schema = new SimpleSchema({
      name: String,
      item: itemSchema
    })

    itemSchema.extend({
      other: String
    })

    expect(schema.objectKeys()).toEqual(['name', 'item'])
    expect(schema.objectKeys('item')).toEqual(['name', 'other'])
  })

  it('supports extending allowedValues', function () {
    const ObjSchema = new SimpleSchema({
      loveType: {
        type: String,
        allowedValues: ['platonic']
      }
    })

    const ListItemSchema = new SimpleSchema({
      name: {
        type: String,
        allowedValues: ['a']
      },
      params: {
        type: Object,
        blackbox: true
      }
    })

    const schema = new SimpleSchema({
      list: {
        type: Array
      },
      'list.$': {
        type: ListItemSchema
      },
      primary: ObjSchema,
      method: {
        type: String,
        allowedValues: ['none', 'some']
      }
    })

    // Top-level field extension
    schema.extend({
      method: {
        allowedValues: [...(schema.getAllowedValuesForKey('method') ?? []), 'all']
      }
    })

    expect(schema.getAllowedValuesForKey('method')).toEqual(['none', 'some', 'all'])

    // Subschema field extension
    ObjSchema.extend({
      loveType: {
        allowedValues: [...(ObjSchema.getAllowedValuesForKey('loveType') ?? []), 'romantic']
      }
    })

    expect(schema.getAllowedValuesForKey('primary.loveType')).toEqual(['platonic', 'romantic'])

    // Subschema field in array field extension
    ListItemSchema.extend({
      name: {
        allowedValues: [...(ListItemSchema.getAllowedValuesForKey('name') ?? []), 'b', 'c']
      }
    })

    expect(schema.getAllowedValuesForKey('list.$.name')).toEqual(['a', 'b', 'c'])
  })

  describe('keys in subschemas', function () {
    it('can override and add keys without changing the original subschema', function () {
      const { base, sub } = getSchemas()
      base.extend({
        'foo.bar': { defaultValue: false },
        'foo.added': [String],
        'list.$.added': Number
      })

      expect(base.clean({ foo: {} })).toEqual({ foo: { bar: false } })
      expect(base.get('foo.bar', 'optional')).toBe(true)
      expect(base.objectKeys('foo')).toEqual(['bar', 'added'])
      expect(base.objectKeys('list.$')).toEqual(['bar', 'added'])

      const context = base.newContext()
      expect(context.validate({ foo: { added: ['a'] }, list: [{ added: 1 }] })).toBe(true)
      expect(context.validate({ foo: { added: [1] }, list: [{}] })).toBe(false)
      expect(context.validationErrors().map(({ name }) => name)).toEqual([
        'foo.added.0',
        'list.0.added'
      ])

      expect(sub.objectKeys()).toEqual(['bar'])
      expect(sub.get('bar', 'defaultValue')).toBe(undefined)
    })

    it('can extend deeply nested subschemas', function () {
      const inner = new SimpleSchema({ a: String })
      const schema = new SimpleSchema({ outer: new SimpleSchema({ inner }) })
      schema.extend({ 'outer.inner.b': String })
      expect(schema.objectKeys('outer.inner')).toEqual(['a', 'b'])
      expect(inner.objectKeys()).toEqual(['a'])
    })
  })

  it('can change constructor options', function () {
    const schema = new SimpleSchema({ a: String })
    schema.extend(
      { b: String },
      {
        clean: { trimStrings: false },
        getErrorMessage: () => 'custom message',
        requiredByDefault: false
      }
    )

    const context = schema.newContext()
    context.validate({})
    expect(context.validationErrors()).toEqual([{ name: 'a', type: 'required', value: undefined }])
    expect(context.keyErrorMessage('a')).toBe('custom message')
    expect(schema.clean({ a: ' x ' })).toEqual({ a: ' x ' })
  })

  it('updates rawDefinition', function () {
    const definition = { a: { type: String, min: 1 }, b: String }
    const schema = new SimpleSchema(definition, { keepRawDefinition: true })
    schema.extend({ a: { max: 5 }, b: Number, c: String })
    schema.extend(new SimpleSchema({ d: Date }, { keepRawDefinition: true }))

    expect(schema.rawDefinition).toEqual({
      a: { type: String, min: 1, max: 5 },
      b: Number,
      c: String,
      d: Date
    })
    // Does not change the object that was passed in
    expect(definition).toEqual({ a: { type: String, min: 1 }, b: String })

    const fromInstance = new SimpleSchema(schema, { keepRawDefinition: true })
    fromInstance.extend({ e: String })
    expect(Object.keys(fromInstance.rawDefinition ?? {})).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(new SimpleSchema({ a: String }).extend({ b: String }).rawDefinition).toBe(null)
  })

  it('get can return a property for any oneOf type', function () {
    const schema = new SimpleSchema({
      id: SimpleSchema.oneOf({ type: String, max: 10 }, { type: Number, max: 99 })
    })
    expect(schema.get('id', 'max')).toBe(10)
    expect(schema.get('id', 'max', undefined, 1)).toBe(99)
    expect(schema.get('id', 'max', undefined, 2)).toBe(undefined)
  })
})
