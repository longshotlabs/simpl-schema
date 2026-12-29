import { expect } from 'expect'

import { SimpleSchema } from '../../src/SimpleSchema.js'

describe('removeNulls', function () {
  const schema = new SimpleSchema(
    {
      name: { type: String, optional: true },
      address: { type: Object, optional: true },
      'address.city': { type: String, optional: true },
      scores: { type: Array, optional: true },
      'scores.$': Number,
      anything: { type: Object, optional: true, blackbox: true }
    },
    { clean: { removeNulls: true } }
  )

  it('is off by default', function () {
    expect(new SimpleSchema({ name: String }).clean({ name: null })).toEqual({ name: null })
  })

  it('removes nulls from documents but not from arrays or blackbox objects', function () {
    expect(schema.clean({ name: null, address: { city: null } })).toEqual({ address: {} })
    expect(schema.clean({ scores: [1, null], anything: { a: null } })).toEqual({
      scores: [1, null],
      anything: { a: null }
    })
    expect(schema.clean({ scores: null })).toEqual({})
  })

  it('unsets fields that are set to null in a modifier', function () {
    expect(schema.clean({ $set: { name: null, 'address.city': null } })).toEqual({
      $unset: { name: '', 'address.city': '' }
    })
    expect(schema.clean({ $set: { address: { city: null } } })).toEqual({ $set: { address: {} } })
    expect(schema.clean({ $push: { scores: null } })).toEqual({ $push: { scores: null } })
  })
})
