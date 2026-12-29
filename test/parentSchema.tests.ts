import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'
import { AutoValueContext, ValidatorContext } from '../src/types.js'

type Context = Pick<AutoValueContext | ValidatorContext, 'field' | 'parentSchema'>

interface Seen {
  field: unknown
  keys: string[]
  names: unknown[]
}

// Collects the value of `name` in every schema from the innermost to the outermost
function look(context: Context): Seen {
  const seen: Seen = { field: context.field('name').value, keys: [], names: [] }
  for (let parent = context.parentSchema; parent !== null; parent = parent.parentSchema) {
    seen.keys.push(parent.key)
    seen.names.push(parent.field('name').value)
  }
  return seen
}

function getSchema(): { schema: SimpleSchema; seen: Record<string, Seen[]> } {
  const seen: Record<string, Seen[]> = { autoValue: [], custom: [], optional: [] }
  const inner = new SimpleSchema({
    name: { type: String, optional: true },
    value: {
      type: String,
      autoValue() {
        seen.autoValue.push(look(this))
        return undefined
      },
      custom() {
        seen.custom.push(look(this))
        return undefined
      },
      optional(this: ValidatorContext) {
        seen.optional.push(look(this))
        return true
      }
    } as any
  })
  const middle = new SimpleSchema({
    name: { type: String, optional: true },
    list: { type: Array, optional: true },
    'list.$': inner
  })
  const schema = new SimpleSchema({
    name: { type: String, optional: true },
    // A plain object is part of the same schema
    plain: { type: Object, optional: true },
    'plain.middle': { type: middle, optional: true }
  })
  return { schema, seen }
}

const list = [
  { name: 'item0', value: 'a' },
  { name: 'item1', value: 'b' }
]
const expected = [0, 1].map((index) => ({
  field: `item${index}`,
  keys: [`list.${index}`, 'plain.middle'],
  names: ['middle', 'root']
}))

describe('parentSchema', function () {
  it('works for autoValue, custom, and function properties', function () {
    const { schema, seen } = getSchema()
    const doc = { name: 'root', plain: { middle: { name: 'middle', list } } }
    schema.clean(doc)
    schema.validate(doc)
    expect(seen.autoValue).toEqual(expected)
    expect(seen.custom).toEqual(expected)
    expect(seen.optional).toEqual(expect.arrayContaining(expected))
  })

  it('works for modifiers that set an entire object', function () {
    const { schema, seen } = getSchema()
    const modifier = { $set: { name: 'root', 'plain.middle': { name: 'middle', list } } }
    schema.clean(modifier)
    schema.validate(modifier, { modifier: true })
    expect(seen.autoValue).toEqual(expected)
    expect(seen.custom).toEqual(expected)
  })

  it('works for modifiers that set a key within a subschema', function () {
    const { schema, seen } = getSchema()
    const modifier = {
      $set: { name: 'root', 'plain.middle.name': 'middle', 'plain.middle.list.0.value': 'a' }
    }
    schema.clean(modifier)
    schema.validate(modifier, { modifier: true })
    const { keys, names } = expected[0]
    expect(seen.autoValue).toContainEqual({ field: undefined, keys, names })
    expect(seen.custom).toEqual([expect.objectContaining({ keys, names })])
  })

  it('works for required fields when the subschema object is missing', function () {
    let names: unknown[] = []
    const sub = new SimpleSchema({
      a: {
        type: String,
        custom() {
          names = look(this).names
          return undefined
        }
      }
    })
    const schema = new SimpleSchema({ name: String, sub })
    expect(schema.newContext().validate({ name: 'root' })).toBe(false)
    expect(names).toEqual(['root'])
  })

  it('is null when the schema is not a subschema', function () {
    const parents: unknown[] = []
    const schema = new SimpleSchema({
      a: {
        type: String,
        autoValue() {
          parents.push(this.parentSchema)
        },
        custom() {
          parents.push(this.parentSchema)
          return undefined
        }
      }
    })
    schema.validate(schema.clean({ a: 'x' }))
    expect(parents).toEqual([null, null])
  })

  it('can set a value from the parent schema (#422)', function () {
    const item = new SimpleSchema({
      currency: {
        type: String,
        autoValue() {
          return this.parentSchema?.field('currency').value
        }
      }
    })
    const schema = new SimpleSchema({ currency: String, items: Array, 'items.$': item })
    expect(schema.clean({ currency: 'USD', items: [{}, {}] })).toEqual({
      currency: 'USD',
      items: [{ currency: 'USD' }, { currency: 'USD' }]
    })
  })

  it('field() is relative to the subschema in autoValue', function () {
    const sub = new SimpleSchema({
      a: { type: String, optional: true },
      b: {
        type: String,
        autoValue() {
          return `${this.field<string>('a').value} ${this.field<string>('.a').value}`
        }
      }
    })
    const schema = new SimpleSchema({ sub, list: Array, 'list.$': sub })
    expect(schema.clean({ sub: { a: 'x' }, list: [{ a: 'y' }] })).toEqual({
      sub: { a: 'x', b: 'x x' },
      list: [{ a: 'y', b: 'y y' }]
    })
  })
})
