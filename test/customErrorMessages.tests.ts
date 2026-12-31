import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'
import { SimpleSchemaOptions } from '../src/types.js'

const error = { type: 'badPort', message: 'Port is reserved' }

const getErrorMessage: SimpleSchemaOptions['getErrorMessage'] = ({ message }) => `Oh no! ${message}`

function getMessages(schema: SimpleSchema, obj: Record<string, unknown>): string[] {
  const context = schema.newContext()
  context.validate(obj)
  return context.validationErrors().map(({ name }) => context.keyErrorMessage(name))
}

function createSchema(options?: SimpleSchemaOptions): SimpleSchema {
  return new SimpleSchema({ port: { type: Number, custom: () => error } }, options)
}

describe('message property of validation errors (#322)', function () {
  it('is used when returned from a custom validator', function () {
    expect(getMessages(createSchema(), { port: 1 })).toEqual(['Port is reserved'])
    expect(
      getMessages(new SimpleSchema({ server: createSchema() }), { server: { port: 1 } })
    ).toEqual(['Port is reserved'])
  })

  it('is used for a thrown error and its details', function () {
    let thrown: any
    try {
      createSchema().validate({ port: 1 })
    } catch (err) {
      thrown = err
    }
    expect(thrown.message).toBe('Port is reserved')
    expect(thrown.details).toEqual([{ ...error, name: 'port', value: 1 }])
  })

  it('is used for errors added in other ways', function () {
    const added = new SimpleSchema({
      port: {
        type: Number,
        custom() {
          this.addValidationErrors([{ ...error, name: 'port', value: this.value }])
          return false
        }
      }
    })
    expect(getMessages(added, { port: 1 })).toEqual(['Port is reserved'])

    const schema = new SimpleSchema({ port: Number })
    schema.addDocValidator(() => [{ ...error, name: 'port', value: 1 }])
    expect(getMessages(schema, { port: 1 })).toEqual(['Port is reserved'])

    const context = new SimpleSchema({ port: Number }).newContext()
    context.addValidationErrors([{ ...error, name: 'port', value: 1 }])
    expect(context.keyErrorMessage('port')).toBe('Port is reserved')
  })

  it('is used only if getErrorMessage does not return a message', function () {
    expect(getMessages(createSchema({ getErrorMessage }), { port: 1 })).toEqual([
      'Oh no! Port is reserved'
    ])
    expect(getMessages(createSchema({ getErrorMessage: () => undefined }), { port: 1 })).toEqual([
      'Port is reserved'
    ])

    globalThis.simpleSchemaGlobalConfig = { getErrorMessage }
    try {
      expect(getMessages(createSchema(), { port: 1 })).toEqual(['Oh no! Port is reserved'])
    } finally {
      globalThis.simpleSchemaGlobalConfig = {}
    }
  })

  it('falls back to the default message if there is no message', function () {
    const schema = new SimpleSchema({
      a: { type: Number, custom: () => 'badPort' },
      b: { type: Number, custom: () => ({ type: 'required', message: '' }) }
    })
    expect(getMessages(schema, { a: 1, b: 1 })).toEqual(['badPort a', 'B is required'])
  })
})
