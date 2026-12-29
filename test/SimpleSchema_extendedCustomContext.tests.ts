import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'

function getSchema(seen: unknown[]): SimpleSchema {
  return new SimpleSchema({
    name: {
      type: String,
      optional(this: any) {
        seen.push(this.role)
        return this.role === 'admin'
      },
      custom(this: any) {
        seen.push(this.role)
        return undefined
      }
    }
  } as any)
}

describe('SimpleSchema - extendedCustomContext', function () {
  const options = { extendedCustomContext: { role: 'admin' } }

  it('is available in function properties and custom validators', function () {
    const seen: unknown[] = []
    const context = getSchema(seen).newContext()

    expect(context.validate({}, options)).toBe(true)
    expect(seen).toEqual(['admin', 'admin'])
    expect(context.validate({})).toBe(false)
  })

  it('is available when validating a modifier', function () {
    const seen: unknown[] = []
    getSchema(seen)
      .newContext()
      .validate({ $set: { name: 'a' } }, { ...options, modifier: true })
    expect(seen).toEqual(['admin', 'admin'])
  })

  it('is available in subschemas and array items', function () {
    const seen: unknown[] = []
    const schema = new SimpleSchema({ items: Array, 'items.$': getSchema(seen) })
    schema.newContext().validate({ items: [{ name: 'a' }] }, options)
    expect(seen).toEqual(['admin', 'admin'])
  })

  it('can be set in constructor options and overridden when validating', function () {
    let seen: unknown[] = []
    const schema = new SimpleSchema(
      {
        name: {
          type: String,
          custom(this: any) {
            seen = [this.role, this.source]
            return undefined
          }
        }
      },
      { extendedCustomContext: { role: 'user', source: 'constructor' } }
    )

    schema.validate({ name: 'a' })
    expect(seen).toEqual(['user', 'constructor'])

    schema.pick('name').validate({ name: 'a' }, options)
    expect(seen).toEqual(['admin', 'constructor'])
  })
})
