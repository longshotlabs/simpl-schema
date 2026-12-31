import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'

describe('async autoValue (#484)', function () {
  it('throws an error if autoValue returns a promise', async function () {
    for (const autoValue of [
      async () => 'a',
      async () => {
        throw new Error('rejected')
      }
    ]) {
      const schema = new SimpleSchema({ o: Object, 'o.a': { type: String, autoValue } })
      const message = 'The autoValue function for "o.a" returned a promise'
      expect(() => schema.clean({ o: {} })).toThrow(message)
      expect(() => schema.clean({ $set: { 'o.a': 'b' } })).toThrow(message)
    }
    // Would fail here if the rejection were not handled
    await new Promise((resolve) => {
      setTimeout(resolve, 5)
    })
  })

  it('allows an object that has a "then" property', function () {
    const value = JSON.parse('{"then":"a"}')
    const schema = new SimpleSchema({
      a: { type: Object, blackbox: true, autoValue: () => value }
    })
    expect(schema.clean({})).toEqual({ a: value })
  })
})
