import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'
import expectErrorLength from './helpers/expectErrorLength.js'
import friendsSchema from './helpers/friendsSchema.js'
import testSchema from './helpers/testSchema.js'

describe('SimpleSchema - allowedValues', function () {
  describe('normal', function () {
    it('valid string', function () {
      expectErrorLength(testSchema, {
        allowedStrings: 'tuna'
      }).toEqual(0)

      expectErrorLength(testSchema, {
        allowedStringsArray: ['tuna', 'fish', 'salad']
      }).toEqual(0)

      expectErrorLength(testSchema, {
        allowedStringsSet: ['tuna', 'fish', 'salad']
      }).toEqual(0)

      // Array of objects
      expectErrorLength(friendsSchema, {
        friends: [
          {
            name: 'Bob',
            type: 'best'
          }
        ],
        enemies: []
      }).toEqual(0)
    })

    it('invalid string', function () {
      expectErrorLength(testSchema, {
        allowedStrings: 'tunas'
      }).toEqual(1)

      // Array
      expectErrorLength(testSchema, {
        allowedStringsArray: ['tuna', 'fish', 'sandwich']
      }).toEqual(1)

      // Set Or Array
      expectErrorLength(testSchema, {
        allowedStringsSet: ['tuna', 'fish', 'sandwich']
      }).toEqual(1)

      // Array of objects
      expectErrorLength(friendsSchema, {
        friends: [
          {
            name: 'Bob',
            type: 'smelly'
          }
        ],
        enemies: []
      }).toEqual(1)
    })

    it('valid number', function () {
      expectErrorLength(testSchema, {
        allowedNumbers: 1
      }).toEqual(0)

      expectErrorLength(testSchema, {
        allowedNumbersArray: [1, 2, 3]
      }).toEqual(0)

      expectErrorLength(testSchema, {
        allowedNumbersSet: [1, 2, 3]
      }).toEqual(0)

      // Array of objects
      expectErrorLength(friendsSchema, {
        friends: [
          {
            name: 'Bob',
            type: 'best',
            a: {
              b: 5000
            }
          }
        ],
        enemies: []
      }).toEqual(0)
    })

    it('invalid number', function () {
      expectErrorLength(testSchema, {
        allowedNumbers: 4
      }).toEqual(1)

      // Array
      expectErrorLength(testSchema, {
        allowedNumbersArray: [1, 2, 3, 4]
      }).toEqual(1)

      // Set or Array
      expectErrorLength(testSchema, {
        allowedNumbersSet: [1, 2, 3, 4]
      }).toEqual(1)

      // Array of objects
      expectErrorLength(friendsSchema, {
        friends: [
          {
            name: 'Bob',
            type: 'best',
            a: {
              b: 'wrong'
            }
          }
        ],
        enemies: []
      }).toEqual(1)
    })
  })

  describe('modifier with $setOnInsert', function () {
    it('valid string', function () {
      expectErrorLength(
        testSchema,
        {
          $setOnInsert: {
            allowedStrings: 'tuna'
          }
        },
        { modifier: true, upsert: true }
      ).toEqual(0)

      // Array
      expectErrorLength(
        testSchema,
        {
          $setOnInsert: {
            allowedStringsArray: ['tuna', 'fish', 'salad']
          }
        },
        { modifier: true, upsert: true }
      ).toEqual(0)

      // Set or Array
      expectErrorLength(
        testSchema,
        {
          $setOnInsert: {
            allowedStringsSet: ['tuna', 'fish', 'salad']
          }
        },
        { modifier: true, upsert: true }
      ).toEqual(0)

      // Array of objects
      expectErrorLength(
        friendsSchema,
        {
          $setOnInsert: {
            friends: [
              {
                name: 'Bob',
                type: 'best'
              }
            ],
            enemies: []
          }
        },
        { modifier: true, upsert: true }
      ).toEqual(0)
    })

    it('invalid string', function () {
      expectErrorLength(
        testSchema,
        {
          $setOnInsert: {
            allowedStrings: 'tunas'
          }
        },
        { modifier: true, upsert: true }
      ).toEqual(1)

      // Array
      expectErrorLength(
        testSchema,
        {
          $setOnInsert: {
            allowedStringsArray: ['tuna', 'fish', 'sandwich']
          }
        },
        { modifier: true, upsert: true }
      ).toEqual(1)

      // Set or Array
      expectErrorLength(
        testSchema,
        {
          $setOnInsert: {
            allowedStringsSet: ['tuna', 'fish', 'sandwich']
          }
        },
        { modifier: true, upsert: true }
      ).toEqual(1)

      // Array of objects
      expectErrorLength(
        friendsSchema,
        {
          $setOnInsert: {
            friends: [
              {
                name: 'Bob',
                type: 'smelly'
              }
            ],
            enemies: []
          }
        },
        { modifier: true, upsert: true }
      ).toEqual(1)
    })

    it('valid number', function () {
      expectErrorLength(
        testSchema,
        {
          $setOnInsert: {
            allowedNumbers: 1
          }
        },
        { modifier: true, upsert: true }
      ).toEqual(0)

      // Array
      expectErrorLength(
        testSchema,
        {
          $setOnInsert: {
            allowedNumbersArray: [1, 2, 3]
          }
        },
        { modifier: true, upsert: true }
      ).toEqual(0)

      // Set or Array
      expectErrorLength(
        testSchema,
        {
          $setOnInsert: {
            allowedNumbersSet: [1, 2, 3]
          }
        },
        { modifier: true, upsert: true }
      ).toEqual(0)

      // Array of objects
      expectErrorLength(
        friendsSchema,
        {
          $setOnInsert: {
            friends: [
              {
                name: 'Bob',
                type: 'best',
                a: {
                  b: 5000
                }
              }
            ],
            enemies: []
          }
        },
        { modifier: true, upsert: true }
      ).toEqual(0)
    })

    it('invalid number', function () {
      expectErrorLength(
        testSchema,
        {
          $setOnInsert: {
            allowedNumbers: 4
          }
        },
        { modifier: true, upsert: true }
      ).toEqual(1)

      // Array
      expectErrorLength(
        testSchema,
        {
          $setOnInsert: {
            allowedNumbersArray: [1, 2, 3, 4]
          }
        },
        { modifier: true, upsert: true }
      ).toEqual(1)

      // Set or Array
      expectErrorLength(
        testSchema,
        {
          $setOnInsert: {
            allowedNumbersSet: [1, 2, 3, 4]
          }
        },
        { modifier: true, upsert: true }
      ).toEqual(1)

      // Array of objects
      expectErrorLength(
        friendsSchema,
        {
          $setOnInsert: {
            friends: [
              {
                name: 'Bob',
                type: 'best',
                a: {
                  b: 'wrong'
                }
              }
            ],
            enemies: []
          }
        },
        { modifier: true, upsert: true }
      ).toEqual(1)
    })
  })

  describe('modifier with $set', function () {
    it('valid string', function () {
      expectErrorLength(
        testSchema,
        {
          $set: {
            allowedStrings: 'tuna'
          }
        },
        { modifier: true }
      ).toEqual(0)

      // Array
      expectErrorLength(
        testSchema,
        {
          $set: {
            allowedStringsArray: ['tuna', 'fish', 'salad']
          }
        },
        { modifier: true }
      ).toEqual(0)

      // Set or Array
      expectErrorLength(
        testSchema,
        {
          $set: {
            allowedStringsSet: ['tuna', 'fish', 'salad']
          }
        },
        { modifier: true }
      ).toEqual(0)

      // Array of objects
      expectErrorLength(
        friendsSchema,
        {
          $set: {
            'friends.$.name': 'Bob'
          }
        },
        { modifier: true }
      ).toEqual(0)

      expectErrorLength(
        friendsSchema,
        {
          $set: {
            'friends.1.name': 'Bob'
          }
        },
        { modifier: true }
      ).toEqual(0)
    })

    it('invalid string', function () {
      expectErrorLength(
        testSchema,
        {
          $set: {
            allowedStrings: 'tunas'
          }
        },
        { modifier: true }
      ).toEqual(1)

      // Array
      expectErrorLength(
        testSchema,
        {
          $set: {
            allowedStringsArray: ['tuna', 'fish', 'sandwich']
          }
        },
        { modifier: true }
      ).toEqual(1)

      // Set or Array
      expectErrorLength(
        testSchema,
        {
          $set: {
            allowedStringsSet: ['tuna', 'fish', 'sandwich']
          }
        },
        { modifier: true }
      ).toEqual(1)

      // Array of objects
      expectErrorLength(
        friendsSchema,
        {
          $set: {
            'friends.$.name': 'Bobby'
          }
        },
        { modifier: true }
      ).toEqual(1)

      expectErrorLength(
        friendsSchema,
        {
          $set: {
            'friends.1.name': 'Bobby'
          }
        },
        { modifier: true }
      ).toEqual(1)
    })

    it('valid number', function () {
      expectErrorLength(
        testSchema,
        {
          $set: {
            allowedNumbers: 1
          }
        },
        { modifier: true }
      ).toEqual(0)

      expectErrorLength(
        testSchema,
        {
          $set: {
            allowedNumbersArray: [1, 2, 3]
          }
        },
        { modifier: true }
      ).toEqual(0)

      expectErrorLength(
        testSchema,
        {
          $set: {
            allowedNumbersSet: [1, 2, 3]
          }
        },
        { modifier: true }
      ).toEqual(0)
    })

    it('invalid number', function () {
      expectErrorLength(
        testSchema,
        {
          $set: {
            allowedNumbers: 4
          }
        },
        { modifier: true }
      ).toEqual(1)

      expectErrorLength(
        testSchema,
        {
          $set: {
            allowedNumbersArray: [1, 2, 3, 4]
          }
        },
        { modifier: true }
      ).toEqual(1)

      expectErrorLength(
        testSchema,
        {
          $set: {
            allowedNumbersSet: [1, 2, 3, 4]
          }
        },
        { modifier: true }
      ).toEqual(1)
    })
  })

  describe('modifier with $inc or $mul', function () {
    // Should not be invalid because we don't know what we're starting from
    for (const operator of ['$inc', '$mul']) {
      it(`${operator} by a number that is not allowed as a value`, function () {
        expectErrorLength(
          testSchema,
          { [operator]: { allowedNumbers: 4 } },
          { modifier: true }
        ).toEqual(0)

        expectErrorLength(
          testSchema,
          { [operator]: { 'allowedNumbersSet.0': 4 } },
          { modifier: true }
        ).toEqual(0)
      })

      it(`${operator} by a number that is not an integer`, function () {
        expectErrorLength(
          testSchema,
          { [operator]: { allowedNumbers: 1.5 } },
          { modifier: true }
        ).toEqual(1)
      })

      it(`${operator} by something other than a number`, function () {
        expectErrorLength(
          testSchema,
          { [operator]: { allowedNumbers: 'wrong' } },
          { modifier: true }
        ).toEqual(1)
      })
    }
  })

  describe('getAllowedValuesForKey', function () {
    it('works', function () {
      const allowedValues = ['a', 'b']
      const schema = new SimpleSchema({
        foo: Array,
        'foo.$': {
          type: String,
          allowedValues
        }
      })
      expect(schema.getAllowedValuesForKey('foo')).toEqual(allowedValues)
    })

    it('works with set, convert to array', function () {
      const allowedValues = new Set(['a', 'b'])
      const schema = new SimpleSchema({
        foo: Array,
        'foo.$': {
          type: String,
          allowedValues
        }
      })
      const fetchedAllowedValues = schema.getAllowedValuesForKey('foo')
      expect(fetchedAllowedValues?.includes('a')).toBe(true)
      expect(fetchedAllowedValues?.includes('b')).toBe(true)
      expect(fetchedAllowedValues?.length).toBe(2)
    })

    it('returns null when allowedValues key is empty', function () {
      const schema = new SimpleSchema({
        foo: Array,
        'foo.$': {
          type: String
        }
      })
      expect(schema.getAllowedValuesForKey('foo')).toEqual(null)
    })
  })
})
