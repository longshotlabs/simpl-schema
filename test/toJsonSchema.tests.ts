import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'
import { toJsonSchema } from '../src/toJsonSchema.js'
import testSchema from './helpers/testSchema.js'

it('converts a SimpleSchema instance to a JSONSchema Document', () => {
  const jsonSchema = toJsonSchema(testSchema, 'ID')
  expect(jsonSchema).toEqual({
    $id: 'ID',
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    type: 'object',
    additionalProperties: false,
    properties: {
      allowedNumbers: {
        type: 'integer'
      },
      allowedNumbersArray: {
        items: {
          type: 'integer'
        },
        type: 'array'
      },
      allowedNumbersSet: {
        items: {
          type: 'integer'
        },
        type: 'array'
      },
      allowedStrings: {
        type: 'string',
        enum: ['tuna', 'fish', 'salad']
      },
      allowedStringsArray: {
        items: {
          type: 'string',
          enum: ['tuna', 'fish', 'salad']
        },
        type: 'array'
      },
      allowedStringsSet: {
        items: {
          type: 'string',
          enum: ['tuna', 'fish', 'salad']
        },
        type: 'array'
      },
      blackBoxObject: {
        additionalProperties: true,
        properties: {},
        required: [],
        type: 'object'
      },
      boolean: {
        type: 'boolean'
      },
      booleanArray: {
        items: {
          type: 'boolean'
        },
        type: 'array'
      },
      customObject: {
        additionalProperties: true,
        properties: {},
        required: [],
        type: 'object'
      },
      date: {
        format: 'date-time',
        type: 'string'
      },
      dateArray: {
        items: {
          format: 'date-time',
          type: 'string'
        },
        type: 'array'
      },
      decimal: {
        type: 'number'
      },
      email: {
        type: 'string',
        pattern: 'bar'
      },
      maxZero: {
        type: 'integer',
        maximum: 0
      },
      minMaxDate: {
        format: 'date-time',
        type: 'string'
      },
      minMaxDateCalculated: {
        format: 'date-time',
        type: 'string'
      },
      minMaxNumber: {
        type: 'integer',
        maximum: 20,
        minimum: 10
      },
      minMaxNumberCalculated: {
        type: 'integer'
      },
      minMaxNumberExclusive: {
        type: 'integer',
        exclusiveMaximum: 20,
        exclusiveMinimum: 10
      },
      minMaxNumberInclusive: {
        type: 'integer',
        maximum: 20,
        minimum: 10
      },
      minMaxString: {
        type: 'string',
        maxLength: 20,
        minLength: 10,
        pattern: '^[a-z0-9_]+$'
      },
      minMaxStringArray: {
        items: {
          type: 'string',
          maxLength: 20,
          minLength: 10
        },
        maxItems: 2,
        minItems: 1,
        type: 'array'
      },
      minZero: {
        type: 'integer',
        minimum: 0
      },
      number: {
        type: 'integer'
      },
      objectArray: {
        items: {
          additionalProperties: false,
          properties: {},
          required: [],
          type: 'object'
        },
        type: 'array'
      },
      refObject: {
        additionalProperties: false,
        properties: {
          number: {
            type: 'number'
          },
          string: {
            type: 'string'
          }
        },
        required: [],
        type: 'object'
      },
      refSchemaArray: {
        items: {
          additionalProperties: false,
          properties: {
            number: {
              type: 'number'
            },
            string: {
              type: 'string'
            }
          },
          required: [],
          type: 'object'
        },
        type: 'array'
      },
      string: {
        type: 'string'
      },
      sub: {
        additionalProperties: false,
        properties: {
          number: {
            type: 'integer'
          }
        },
        required: [],
        type: 'object'
      },
      url: {
        type: 'string'
      }
    },
    required: []
  })
})

it('converts oneOf to anyOf', () => {
  const schemaOne = new SimpleSchema({
    itemRef: String,
    partNo: String
  })

  const schemaTwo = new SimpleSchema({
    anotherIdentifier: String,
    partNo: String
  })

  const combinedSchema = new SimpleSchema({
    item: SimpleSchema.oneOf(String, schemaOne, schemaTwo)
  })

  const jsonSchema = toJsonSchema(combinedSchema)
  expect(jsonSchema).toEqual({
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    type: 'object',
    additionalProperties: false,
    properties: {
      item: {
        anyOf: [
          {
            type: 'string'
          },
          {
            additionalProperties: false,
            properties: {
              itemRef: {
                type: 'string'
              },
              partNo: {
                type: 'string'
              }
            },
            required: ['itemRef', 'partNo'],
            type: 'object'
          },
          {
            additionalProperties: false,
            properties: {
              anotherIdentifier: {
                type: 'string'
              },
              partNo: {
                type: 'string'
              }
            },
            required: ['anotherIdentifier', 'partNo'],
            type: 'object'
          }
        ]
      }
    },
    required: ['item']
  })
})

it('converts minCount and maxCount to minItems and maxItems', () => {
  const schema = new SimpleSchema({
    both: { type: Array, minCount: 1, maxCount: 3 },
    'both.$': String,
    zero: { type: Array, minCount: 0, maxCount: 0 },
    'zero.$': String,
    calculated: { type: Array, minCount: () => 1, maxCount: () => 3 } as any,
    'calculated.$': String,
    oneOf: SimpleSchema.oneOf({ type: Array, maxCount: 2 }, String),
    'oneOf.$': String
  })

  const items = { type: 'string' }
  expect(toJsonSchema(schema).properties).toEqual({
    both: { type: 'array', items, minItems: 1, maxItems: 3 },
    zero: { type: 'array', items, minItems: 0, maxItems: 0 },
    // Function properties are ignored
    calculated: { type: 'array', items },
    oneOf: { anyOf: [{ type: 'array', items, maxItems: 2 }, { type: 'string' }] }
  })
})

it('converts regEx to a pattern without delimiters or flags', () => {
  const schema = new SimpleSchema({
    simple: /^b$/,
    slash: /^a\/b$/,
    global: /^b$/g,
    unicode: /^\p{L}$/u,
    ignoreCase: /^b$/i,
    multiline: /^b$/m,
    dotAll: /^.$/s
  })

  expect(toJsonSchema(schema).properties).toEqual({
    simple: { type: 'string', pattern: '^b$' },
    slash: { type: 'string', pattern: '^a\\/b$' },
    global: { type: 'string', pattern: '^b$' },
    unicode: { type: 'string', pattern: '^\\p{L}$' },
    // JSONSchema has no equivalent for flags that change what matches
    ignoreCase: { type: 'string' },
    multiline: { type: 'string' },
    dotAll: { type: 'string' }
  })
})

it('converts defaultValue to default', () => {
  const subSchema = new SimpleSchema({
    title: { type: String, defaultValue: 'untitled' }
  })
  const schema = new SimpleSchema({
    string: { type: String, defaultValue: 'anonymous' },
    emptyString: { type: String, defaultValue: '' },
    integer: { type: SimpleSchema.Integer, defaultValue: 0 },
    boolean: { type: Boolean, defaultValue: false },
    any: { type: SimpleSchema.Any, defaultValue: null },
    array: { type: Array, defaultValue: [] },
    'array.$': String,
    object: { type: Object, defaultValue: {} },
    'object.nested': { type: String, defaultValue: 'hi' },
    sub: { type: subSchema, defaultValue: { title: 'custom' } },
    oneOf: { type: SimpleSchema.oneOf(String, Number), defaultValue: 'x' },
    undefinedDefault: { type: String, defaultValue: undefined }
  })

  expect(toJsonSchema(schema).properties).toEqual({
    string: { type: 'string', default: 'anonymous' },
    emptyString: { type: 'string', default: '' },
    integer: { type: 'integer', default: 0 },
    boolean: { type: 'boolean', default: false },
    any: { default: null },
    array: { type: 'array', items: { type: 'string' }, default: [] },
    object: {
      type: 'object',
      additionalProperties: false,
      properties: {
        nested: { type: 'string', default: 'hi' }
      },
      required: ['nested'],
      default: {}
    },
    sub: {
      type: 'object',
      additionalProperties: false,
      properties: {
        title: { type: 'string', default: 'untitled' }
      },
      required: ['title'],
      default: { title: 'custom' }
    },
    oneOf: {
      anyOf: [{ type: 'string' }, { type: 'number' }],
      default: 'x'
    },
    undefinedDefault: { type: 'string' }
  })
})
