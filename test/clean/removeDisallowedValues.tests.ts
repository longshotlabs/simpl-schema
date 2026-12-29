import { expect } from 'expect'

import { SimpleSchema } from '../../src/SimpleSchema.js'

describe('removeDisallowedValues', function () {
  const schema = new SimpleSchema(
    {
      state: { type: String, allowedValues: ['AL', 'AK'], optional: true },
      size: { type: Number, allowedValues: new Set([1, 2]), optional: true },
      calculated: { type: String, allowedValues: () => ['a'], optional: true },
      either: {
        type: SimpleSchema.oneOf({ type: String, allowedValues: ['a'] }, Number),
        optional: true
      },
      tags: { type: Array, optional: true },
      'tags.$': { type: String, allowedValues: ['x', 'y'] },
      sub: {
        type: new SimpleSchema({ state: { type: String, allowedValues: ['AL'] } }),
        optional: true
      }
    },
    { clean: { removeDisallowedValues: true } }
  )

  it('is off by default', function () {
    const defaultSchema = new SimpleSchema({ state: { type: String, allowedValues: ['AL'] } })
    expect(defaultSchema.clean({ state: 'D' })).toEqual({ state: 'D' })
  })

  it('removes only values that are not allowed', function () {
    expect(schema.clean({ state: 'D', size: 3 })).toEqual({})
    expect(schema.clean({ state: 'AL', size: 2 })).toEqual({ state: 'AL', size: 2 })
    expect(schema.clean({ tags: ['x', 'bad', 'y'] })).toEqual({ tags: ['x', 'y'] })
    expect(schema.clean({ sub: { state: 'D' } })).toEqual({ sub: {} })
    expect(schema.clean({ state: null })).toEqual({ state: null })
  })

  it('checks the value after other cleaning', function () {
    expect(schema.clean({ state: ' AL ', size: '2' })).toEqual({ state: 'AL', size: 2 })
  })

  it('skips functions and oneOf types that allow any value', function () {
    expect(schema.clean({ calculated: 'b', either: 'b' })).toEqual({ calculated: 'b', either: 'b' })
  })

  it('works with modifiers', function () {
    expect(schema.clean({ $set: { state: 'D', size: 1 } })).toEqual({ $set: { size: 1 } })
    expect(schema.clean({ $push: { tags: { $each: ['x', 'bad'] } } })).toEqual({
      $push: { tags: { $each: ['x'] } }
    })
    expect(schema.clean({ $push: { tags: 'bad' } })).toEqual({})
    // These do not set a value
    expect(schema.clean({ $pull: { tags: 'bad' } })).toEqual({ $pull: { tags: 'bad' } })
    expect(schema.clean({ $unset: { state: 'D' } })).toEqual({ $unset: { state: 'D' } })
  })
})
