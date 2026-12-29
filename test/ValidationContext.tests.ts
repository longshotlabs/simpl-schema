import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'

describe('ValidationContext', function () {
  it('throws a clear error when validate is passed an array', function () {
    const schema = new SimpleSchema({ name: String })
    expect(() => {
      schema.newContext().validate([{ name: 'Bill' }] as any)
    }).toThrow('The first argument of validate() must be an object, not an array')

    // The convenience function on the schema still supports arrays
    expect(() => {
      schema.validate([{ name: 'Bill' }, { name: 'Joe' }])
    }).not.toThrow()
    expect(() => {
      schema.validate([{ name: 'Bill' }, {}])
    }).toThrow('Name is required')
  })

  it('keeps only the first error per key unless multipleErrorsPerKey is true', function () {
    const schema = new SimpleSchema({
      password: {
        type: String,
        custom() {
          this.addValidationErrors([
            { name: this.key, type: 'tooShort', value: this.value },
            { name: this.key, type: 'needsDigit', value: this.value }
          ])
          return false
        }
      }
    })
    const context = schema.newContext()
    const types = (): string[] => context.validationErrors().map(({ type }) => type)

    context.validate({ password: 'a' })
    expect(types()).toEqual(['tooShort'])

    context.validate({ password: 'a' }, { multipleErrorsPerKey: true })
    expect(types()).toEqual(['tooShort', 'needsDigit'])
    expect(context.getErrorForKey('password')?.type).toBe('tooShort')

    context.validate({ password: 'a' }, { multipleErrorsPerKey: true, ignore: ['tooShort'] })
    expect(types()).toEqual(['needsDigit'])
  })

  it('can disallow arrays when validating with a schema', function () {
    const schema = new SimpleSchema({ name: String })
    const message = 'must be an object, not an array'
    const options = { allowArray: false }

    expect(() => schema.validate([{ name: 'a' }])).not.toThrow()
    expect(() => schema.validate([{ name: 'a' }], options)).toThrow(message)
    expect(() => schema.validator(options)([{ name: 'a' }])).toThrow(message)
    expect(() => schema.validator(options)({ name: 'a' })).not.toThrow()
  })
})
