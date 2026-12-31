import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'
import ValidationContext from '../src/ValidationContext.js'

const schema = new SimpleSchema({
  to: { type: Array, optional: true, maxCount: 2 },
  'to.$': { type: String, regEx: /@/ },
  toOther: { type: String, optional: true, maxLength: 2 },
  friends: { type: Array, optional: true },
  'friends.$': Object,
  'friends.$.name': String,
  'friends.$.emails': { type: Array, optional: true },
  'friends.$.emails.$': { type: String, regEx: /@/ }
})

function validate(obj: Record<string, unknown>, options = {}): ValidationContext {
  const context = schema.newContext()
  context.validate(obj, options)
  return context
}

describe('ValidationContext - anyArrayItemIsInvalid (#237)', function () {
  it('is true only if an array item has an error', function () {
    const context = validate({ to: ['a@b', 'bad'] })
    expect(context.anyArrayItemIsInvalid('to')).toBe(true)
    expect(context.keyIsInvalid('to')).toBe(false)
    expect(context.anyArrayItemIsInvalid('friends')).toBe(false)

    expect(validate({ to: ['a@b'] }).anyArrayItemIsInvalid('to')).toBe(false)
    expect(schema.newContext().anyArrayItemIsInvalid('to')).toBe(false)
  })

  it('does not include errors of the array itself or of similar keys', function () {
    const context = validate({ to: ['a@b', 'a@b', 'a@b'], toOther: 'long' })
    expect(context.keyIsInvalid('to')).toBe(true)
    expect(context.keyIsInvalid('toOther')).toBe(true)
    expect(context.anyArrayItemIsInvalid('to')).toBe(false)
  })

  it('includes errors within an item', function () {
    const context = validate({ friends: [{ name: 'a' }, { name: 'b', emails: ['bad'] }] })
    expect(context.anyArrayItemIsInvalid('friends')).toBe(true)
    expect(context.anyArrayItemIsInvalid('friends.0.emails')).toBe(false)
    expect(context.anyArrayItemIsInvalid('friends.1.emails')).toBe(true)
    expect(context.anyArrayItemIsInvalid('friends.$.emails')).toBe(true)
    // Not an array
    expect(context.anyArrayItemIsInvalid('friends.1')).toBe(false)
  })

  it('works for a modifier', function () {
    const context = validate({ $set: { to: ['bad'] } }, { modifier: true })
    expect(context.anyArrayItemIsInvalid('to')).toBe(true)
  })
})
