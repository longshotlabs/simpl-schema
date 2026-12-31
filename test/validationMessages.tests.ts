import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'
import { ValidationMessages } from '../src/types.js'

function getMessage(schema: SimpleSchema, obj: Record<string, unknown>, options = {}): string {
  const context = schema.newContext()
  context.validate(obj, options)
  const [error] = context.validationErrors()
  return error === undefined ? '' : context.keyErrorMessage(error.name)
}

function createSchema(validationMessages: ValidationMessages, options = {}): SimpleSchema {
  return new SimpleSchema({ port: { type: Number, max: 9, validationMessages } }, options)
}

describe('validationMessages (#322)', function () {
  it('uses the message for the error type', function () {
    const schema = createSchema({
      maxNumber: 'Too big',
      required: (error, label) => `${label} is missing (${error.type})`
    })
    expect(getMessage(schema, { port: 10 })).toBe('Too big')
    expect(getMessage(schema, { $set: { port: 10 } }, { modifier: true })).toBe('Too big')
    expect(getMessage(schema, {})).toBe('Port is missing (required)')
    expect(getMessage(schema, { port: 'a' })).toBe('Port must be of type Number')
    expect(getMessage(schema, { port: 1 })).toBe('')
  })

  it('uses a single message for every error', function () {
    for (const message of ['Bad port', () => 'Bad port']) {
      const schema = createSchema(message)
      expect(getMessage(schema, { port: 10 })).toBe('Bad port')
      expect(getMessage(schema, {})).toBe('Bad port')
      expect(() => schema.validate({ port: 10 })).toThrow('Bad port')
    }
  })

  it('works with custom error types', function () {
    const schema = new SimpleSchema({
      port: { type: Number, custom: () => 'reserved', validationMessages: { reserved: 'Reserved' } }
    })
    expect(getMessage(schema, { port: 1 })).toBe('Reserved')
  })

  it('is used before getErrorMessage, which is used if there is no message', function () {
    const options = { getErrorMessage: () => 'from getErrorMessage' }
    expect(getMessage(createSchema({ maxNumber: 'Too big' }, options), { port: 10 })).toBe(
      'Too big'
    )
    expect(getMessage(createSchema({ maxNumber: 'Too big' }, options), {})).toBe(
      'from getErrorMessage'
    )
    expect(
      getMessage(
        createSchema(() => undefined, options),
        {}
      )
    ).toBe('from getErrorMessage')
  })

  it('calls functions each time', function () {
    let language = 'en'
    const schema = createSchema(() => (language === 'en' ? 'Too big' : 'Demasiado grande'))
    const context = schema.newContext()
    context.validate({ port: 10 })
    expect(context.keyErrorMessage('port')).toBe('Too big')
    language = 'es'
    expect(context.keyErrorMessage('port')).toBe('Demasiado grande')
  })

  it('works in subschemas, array items, and additional properties', function () {
    const inner = createSchema({ maxNumber: 'Too big' })
    const schema = new SimpleSchema(
      {
        server: { type: inner, optional: true },
        servers: { type: Array, optional: true },
        'servers.$': inner,
        ports: { type: Array, optional: true, validationMessages: 'Bad list' },
        'ports.$': { type: Number, validationMessages: 'Bad item' }
      },
      { additionalProperties: { type: Number, validationMessages: 'Bad extra' } }
    )
    expect(getMessage(schema, { server: { port: 10 } })).toBe('Too big')
    expect(getMessage(schema, { servers: [{ port: 1 }, { port: 10 }] })).toBe('Too big')
    expect(getMessage(schema, { ports: ['a'] })).toBe('Bad item')
    expect(getMessage(schema, { ports: 1 })).toBe('Bad list')
    expect(getMessage(schema, { other: 'a' })).toBe('Bad extra')
  })

  it('is kept by pick, omit and extend, and can be replaced', function () {
    const schema = createSchema('Bad port')
    expect(getMessage(schema.pick('port'), {})).toBe('Bad port')
    expect(getMessage(schema.clone().extend({ port: { max: 5 } }), { port: 6 })).toBe('Bad port')
    expect(
      getMessage(schema.clone().extend({ port: { validationMessages: 'New' } }), { port: 10 })
    ).toBe('New')
  })

  it('ignores inherited properties', function () {
    const schema = new SimpleSchema(
      { a: { type: Number, custom: () => 'toString', validationMessages: {} } },
      { getErrorMessage: () => 'from getErrorMessage' }
    )
    expect(getMessage(schema, { a: 1 })).toBe('from getErrorMessage')
  })

  it('throws an error for invalid values', function () {
    for (const invalid of [null, 5, ['a'], { required: 5 }, { required: null }]) {
      expect(() => createSchema(invalid as unknown as ValidationMessages)).toThrow(
        'Invalid definition for port field: "validationMessages" must be'
      )
    }
  })
})
