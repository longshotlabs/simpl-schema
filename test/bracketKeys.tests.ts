import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'

const address = new SimpleSchema({
  city: { type: String, optional: true },
  country: { type: String, defaultValue: 'US' },
  updated: {
    type: Boolean,
    optional: true,
    autoValue() {
      return this.siblingField('city').isSet ? true : undefined
    }
  }
})

const schema = new SimpleSchema({
  name: { type: String, optional: true },
  people: { type: Array, optional: true },
  'people.$': Object,
  'people.$.age': { type: Number, optional: true },
  'people.$.nickname': { type: String, optional: true },
  'people.$.address': { type: address, optional: true }
})

describe('keys that have brackets', function () {
  it('removes them if they are not in the schema', function () {
    for (const key of ['bad[', 'bad]', 'bad[a]', '[bad]', 'name[', 'name[0]', '][']) {
      for (const value of [1, 'a', { b: 1 }, [1]]) {
        expect(schema.clean({ name: 'a', [key]: value })).toEqual({ name: 'a' })
        expect(schema.clean({ people: [{ age: 1, [key]: value }] })).toEqual({
          people: [{ age: 1 }]
        })
        expect(schema.clean({ $set: { name: 'a', [key]: value } })).toEqual({
          $set: { name: 'a' }
        })
      }
    }
  })

  it('cleans values for all positional operators in the same way', function () {
    for (const operator of ['0', '$', '$[]', '$[person]']) {
      const key = `people.${operator}`
      expect(
        schema.clean({ $set: { [`${key}.age`]: '5', [`${key}.bad`]: 1, [`${key}.bad[`]: 1 } })
      ).toEqual({ $set: { [`${key}.age`]: 5 } })
      expect(schema.clean({ $set: { [`${key}.nickname`]: ' ' } })).toEqual({
        $unset: { [`${key}.nickname`]: '' }
      })
      expect(schema.clean({ $set: { [key]: { address: { city: ' a ', bad: 1 } } } })).toEqual({
        $set: { [key]: { address: { city: 'a', country: 'US', updated: true } } }
      })
    }
  })

  it('adds automatic values for all positional operators in the same way', function () {
    for (const operator of ['0', '$', '$[]', '$[person]']) {
      const key = `people.${operator}.address`
      const modifier = { $set: { [`${key}.city`]: 'a' } }
      expect(schema.clean(modifier)).toEqual({
        $set: { [`${key}.city`]: 'a', [`${key}.updated`]: true }
      })
      expect(schema.clean(modifier, { isUpsert: true })).toEqual({
        $set: { [`${key}.city`]: 'a', [`${key}.updated`]: true },
        $setOnInsert: { [`${key}.country`]: 'US' }
      })
    }
  })

  it('works if they are in the schema', function () {
    const bracketSchema = new SimpleSchema({
      'a[b]': { type: Number, defaultValue: 1 },
      c: { type: Object, optional: true },
      'c.d[]': { type: Number, defaultValue: 2 },
      'c.e': { type: Number, optional: true }
    })
    expect(bracketSchema.clean({ c: {} })).toEqual({ 'a[b]': 1, c: { 'd[]': 2 } })
    expect(bracketSchema.clean({ 'a[b]': '3', c: { 'd[]': '4' } })).toEqual({
      'a[b]': 3,
      c: { 'd[]': 4 }
    })
    expect(bracketSchema.clean({ $set: { 'c.e': 1 } }, { isUpsert: true })).toEqual({
      $set: { 'c.e': 1 },
      $setOnInsert: { 'a[b]': 1, 'c.d[]': 2 }
    })
  })
})
