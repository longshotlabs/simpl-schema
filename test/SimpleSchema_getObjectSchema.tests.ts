import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'

describe('SimpleSchema', function () {
  describe('getObjectSchema', function () {
    it('top level object', function () {
      const schema = new SimpleSchema({
        foo: Object,
        'foo.aaa': {
          type: String,
          optional: true
        },
        'foo.bbb': {
          type: Object,
          optional: true
        },
        'foo.bbb.zzz': {
          type: Number
        }
      })

      const newSchema = schema.getObjectSchema('foo')
      expect(newSchema.mergedSchema()).toEqual({
        aaa: {
          type: SimpleSchema.oneOf(String),
          label: 'Aaa',
          optional: true
        },
        bbb: {
          type: SimpleSchema.oneOf(Object),
          label: 'Bbb',
          optional: true
        },
        'bbb.zzz': {
          type: SimpleSchema.oneOf(Number),
          label: 'Zzz',
          optional: false
        }
      })
    })

    it('second level object', function () {
      const schema = new SimpleSchema({
        foo: Object,
        'foo.aaa': {
          type: String,
          optional: true
        },
        'foo.bbb': {
          type: Object,
          optional: true
        },
        'foo.bbb.zzz': {
          type: Number
        }
      })

      const newSchema = schema.getObjectSchema('foo.bbb')
      expect(newSchema.mergedSchema()).toEqual({
        zzz: {
          type: SimpleSchema.oneOf(Number),
          label: 'Zzz',
          optional: false
        }
      })
    })

    it('object in array', function () {
      const schema = new SimpleSchema({
        foo: Object,
        'foo.aaa': {
          type: Array,
          optional: true
        },
        'foo.aaa.$': {
          type: Object
        },
        'foo.aaa.$.zzz': {
          type: String,
          optional: true
        },
        'foo.aaa.$.yyy': {
          type: Boolean
        }
      })

      const newSchema = schema.getObjectSchema('foo.aaa.$')
      expect(newSchema.mergedSchema()).toEqual({
        zzz: {
          type: SimpleSchema.oneOf(String),
          label: 'Zzz',
          optional: true
        },
        yyy: {
          type: SimpleSchema.oneOf(Boolean),
          label: 'Yyy',
          optional: false
        }
      })
    })

    it('keeps nested subschemas when extracting a subschema', function () {
      const options = new SimpleSchema({ label: String })
      const field = new SimpleSchema({ name: String, options })
      const schema = new SimpleSchema({ field })

      const scoped = schema.getObjectSchema('field')
      expect(scoped.mergedSchema()).toEqual(field.mergedSchema())
      expect(scoped.newContext().validate({ name: 'Color', options: { label: 'Red' } })).toBe(true)
      expect(scoped.newContext().validate({ name: 'Color', options: { label: 42 } })).toBe(false)
    })

    it('keeps subschemas and dotted keys when extracting an array item by index', function () {
      const schema = new SimpleSchema({
        rows: Array,
        'rows.$': Object,
        'rows.$.details': Object,
        'rows.$.details.name': String,
        'rows.$.options': new SimpleSchema({ enabled: Boolean })
      })

      const row = schema.getObjectSchema('rows.0')
      expect(Object.keys(row.schema())).toEqual(['details', 'details.name', 'options'])
      expect(row.getObjectSchema('options').schema('enabled')).toBeDefined()
    })

    it('subschema', function () {
      const schema = new SimpleSchema({
        foo: new SimpleSchema({
          aaa: {
            type: String,
            optional: true
          },
          bbb: {
            type: Object,
            optional: true
          },
          'bbb.zzz': {
            type: Number
          }
        })
      })

      const newSchema = schema.getObjectSchema('foo')
      expect(newSchema.mergedSchema()).toEqual({
        aaa: {
          type: SimpleSchema.oneOf(String),
          label: 'Aaa',
          optional: true
        },
        bbb: {
          type: SimpleSchema.oneOf(Object),
          label: 'Bbb',
          optional: true
        },
        'bbb.zzz': {
          type: SimpleSchema.oneOf(Number),
          label: 'Zzz',
          optional: false
        }
      })
    })
  })
})
