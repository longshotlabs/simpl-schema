import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'
import { CleanerContext } from '../src/types.js'

function upper(value: unknown): string | undefined {
  return typeof value === 'string' ? value.toUpperCase() : undefined
}

function createSchema(options = {}): SimpleSchema {
  const schema = new SimpleSchema(
    {
      a: { type: String, optional: true },
      n: { type: Number, optional: true },
      d: { type: Date, optional: true },
      o: { type: Object, optional: true },
      'o.x': { type: String, optional: true },
      list: { type: Array, optional: true },
      'list.$': String,
      bb: { type: Object, optional: true, blackbox: true },
      def: { type: String, optional: true, defaultValue: 'default' }
    },
    options
  )
  schema.addCleaner(upper)
  return schema
}

const noAutoValues = { getAutoValues: false }

describe('addCleaner (#251)', function () {
  it('can change values at every level', function () {
    const d = new Date()
    const doc = { a: 'a', n: 1, d, o: { x: 'x' }, list: ['b', 'c'], bb: { y: 'y' } }
    expect(createSchema().clean(doc)).toEqual({
      a: 'A',
      n: 1,
      d,
      o: { x: 'X' },
      list: ['B', 'C'],
      bb: { y: 'y' },
      def: 'default'
    })
    expect(doc.a).toBe('a')
  })

  it('works in modifiers, only for operators that set a value', function () {
    const schema = createSchema()
    expect(
      schema.clean(
        {
          $set: { a: 'a', 'o.x': 'x' },
          $push: { list: { $each: ['b'] } },
          $pull: { list: 'c' },
          $unset: { def: '' }
        },
        noAutoValues
      )
    ).toEqual({
      $set: { a: 'A', 'o.x': 'X' },
      $push: { list: { $each: ['B'] } },
      $pull: { list: 'c' },
      $unset: { def: '' }
    })
    expect(schema.clean({ $addToSet: { list: 'b' } }, noAutoValues)).toEqual({
      $addToSet: { list: 'B' }
    })
  })

  it('runs after converting types and before the other steps', function () {
    const schema = new SimpleSchema({ a: { type: String, optional: true }, b: String })
    schema.addCleaner((value) => (value === '5' ? ' five ' : ''))
    expect(schema.clean({ a: 'gone', b: 5 })).toEqual({ b: 'five' })
  })

  it('runs even if all other cleaning is off', function () {
    const off = {
      autoConvert: false,
      filter: false,
      getAutoValues: false,
      removeEmptyStrings: false,
      trimStrings: false
    }
    expect(createSchema().clean({ a: ' a ', other: 'b' }, off)).toEqual({ a: ' A ', other: 'B' })
  })

  it('runs in order, with each one getting the previous value', function () {
    const schema = createSchema()
    schema.addCleaner((value) => `${value}1`)
    schema.addCleaner(function () {
      return `${this.value}2`
    })
    expect(schema.clean({ a: 'a' }, noAutoValues)).toEqual({ a: 'A12' })
  })

  it('provides the context', function () {
    const calls: CleanerContext[] = []
    const schema = new SimpleSchema({ list: Array, 'list.$': { type: String, max: 9 } })
    schema.addCleaner(function () {
      calls.push(this)
      return undefined
    })
    schema.clean({ $set: { 'list.0': 'a' } })
    schema.clean({ other: 1 }, { filter: false })
    expect(calls).toEqual([
      {
        definition: expect.objectContaining({ label: expect.any(String), max: 9, type: String }),
        genericKey: 'list.$',
        isModifier: true,
        key: 'list.0',
        operator: '$set',
        value: 'a'
      },
      {
        definition: null,
        genericKey: 'other',
        isModifier: false,
        key: 'other',
        operator: null,
        value: 1
      }
    ])
  })

  it('runs cleaners of a subschema only for its keys', function () {
    const sub = new SimpleSchema({ x: String })
    const keys: string[] = []
    const schema = new SimpleSchema(
      { a: String, sub, subs: Array, 'subs.$': sub },
      { additionalProperties: sub }
    )
    // The cleaner is added after the subschema is used
    sub.addCleaner(function (value) {
      keys.push(this.key)
      return upper(value)
    })
    expect(schema.clean({ a: 'a', sub: { x: 'x' }, subs: [{ x: 'y' }], more: { x: 'z' } })).toEqual(
      { a: 'a', sub: { x: 'X' }, subs: [{ x: 'Y' }], more: { x: 'Z' } }
    )
    expect(keys).toEqual(['sub.x', 'subs.0.x', 'more.x'])
    expect(schema.clean({ $set: { 'sub.x': 'x', a: 'a' } })).toEqual({
      $set: { 'sub.x': 'X', a: 'a' }
    })
  })

  it('works with a subschema that does not have cleaners', function () {
    const sub = new SimpleSchema({ x: String })
    // @ts-expect-error Simulate a subschema from an older version
    delete sub._cleaners
    const schema = new SimpleSchema({ sub })
    schema.addCleaner(upper)
    expect(schema.clean({ sub: { x: 'x' } })).toEqual({ sub: { x: 'X' } })
    expect(new SimpleSchema({ a: String }).extend(sub).clean({ a: 'a' })).toEqual({ a: 'a' })
  })

  it('is kept by schemas made from this one', function () {
    const schema = createSchema()
    const doc = { a: 'a' }
    for (const other of [
      schema.clone(),
      schema.pick('a'),
      schema.omit('n'),
      new SimpleSchema({ b: { type: String, optional: true } }).extend(schema)
    ]) {
      expect(other.clean(doc, noAutoValues)).toEqual({ a: 'A' })
    }

    // The copy has its own list
    const copy = schema.clone()
    copy.addCleaner(() => 'copy')
    expect(schema.clean(doc, noAutoValues)).toEqual({ a: 'A' })
  })

  it('can be added for all schemas', function () {
    const schema = new SimpleSchema({ a: String })
    SimpleSchema.addCleaner(upper)
    try {
      expect(schema.clean({ a: 'a' })).toEqual({ a: 'A' })
    } finally {
      // @ts-expect-error Private
      SimpleSchema._cleaners.length = 0
    }
    expect(schema.clean({ a: 'a' })).toEqual({ a: 'a' })
  })

  it('runs the cleaners of a subschema within another subschema', function () {
    const inner = new SimpleSchema({ name: String })
    inner.addCleaner((value) => (typeof value === 'string' ? value.toUpperCase() : undefined))
    const schema = new SimpleSchema({ a: new SimpleSchema({ inner, name: String }) })
    expect(schema.clean({ a: { inner: { name: 'a' }, name: 'b' } })).toEqual({
      a: { inner: { name: 'A' }, name: 'b' }
    })
  })
})
