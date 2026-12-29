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
})
