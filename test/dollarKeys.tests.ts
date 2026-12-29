import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'

describe('document keys that start with $', function () {
  const schema = new SimpleSchema({
    $body: { type: Object, blackbox: true, optional: true },
    $options: { type: Object, optional: true },
    '$options.limit': Number,
    $name: { type: String, defaultValue: 'none' },
    count: { type: Number, optional: true }
  })

  it('cleans keys that are in the schema', function () {
    expect(
      schema.clean({
        $body: { a: 1 },
        $options: { limit: '5', extra: 1 },
        $name: ' x ',
        count: '2'
      })
    ).toEqual({ $body: { a: 1 }, $options: { limit: 5 }, $name: 'x', count: 2 })
    expect(schema.clean({ $body: { a: 1 } })).toEqual({ $body: { a: 1 }, $name: 'none' })
  })

  it('keeps keys when using a validator with the clean option', function () {
    const validate = schema.validator({ clean: true })
    const obj = { $body: { a: 1 }, extra: true }
    validate(obj)
    expect(obj).toEqual({ $body: { a: 1 }, $name: 'none' })
  })

  it('validates keys that are in the schema', function () {
    const context = schema.newContext()
    expect(context.validate({ $body: { $a: 1 }, $name: 'x' })).toBe(true)
    expect(context.validate({ $options: {}, $name: 1 })).toBe(false)
    expect(context.validationErrors().map(({ name, type }) => [name, type])).toEqual([
      ['$options.limit', 'required'],
      ['$name', 'expectedType']
    ])
  })

  it('can get the value of a $ key from another field', function () {
    let info: unknown
    const fieldSchema = new SimpleSchema({
      $body: { type: Object, blackbox: true },
      a: {
        type: String,
        custom() {
          info = this.field('$body')
          return undefined
        }
      }
    })
    fieldSchema.validate({ $body: { b: 1 }, a: 'x' })
    expect(info).toEqual({ isSet: true, operator: null, value: { b: 1 } })
  })

  it('removes $ keys that are not in the schema when isModifier is false', function () {
    expect(schema.clean({ $other: { a: 1 }, count: '2' }, { isModifier: false })).toEqual({
      $name: 'none',
      count: 2
    })
  })

  it('still throws an error when validating keys that may be operators', function () {
    const message = 'you must set the modifier option to true'
    expect(() => schema.validate({ $set: { count: 1 } })).toThrow(message)
    expect(() => schema.validate({ $body: {}, $set: { count: 1 } })).toThrow(message)
  })

  it('still supports modifiers for schemas that have $ keys', function () {
    expect(schema.clean({ $set: { count: '2', extra: 1 } }, { getAutoValues: false })).toEqual({
      $set: { count: 2 }
    })
    expect(schema.newContext().validate({ $set: { count: 2 } }, { modifier: true })).toBe(true)

    const obj = { $set: { count: '2' } }
    schema.validator({ clean: true, modifier: true })(obj)
    expect(obj).toEqual({ $set: { count: 2 } })
  })
})
