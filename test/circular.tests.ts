import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'

function createCircularObject(): Record<string, any> {
  const list: unknown[] = [1]
  list.push(list)
  const circular: Record<string, any> = { list, value: 1 }
  circular.self = circular
  return circular
}

const schema = new SimpleSchema({
  any: { type: SimpleSchema.Any, optional: true },
  list: { type: Array, blackbox: true, optional: true },
  object: { type: Object, blackbox: true, optional: true }
})

describe('objects that contain themselves (#268)', function () {
  for (const key of ['any', 'object']) {
    it(`cleans and validates them in the ${key} field`, function () {
      const original = createCircularObject()
      const { [key]: result, ...rest } = schema.clean({ [key]: original, extra: 1 }) as any
      expect(rest).toEqual({})
      expect(Object.keys(result)).toEqual(['list', 'value', 'self'])
      expect(result).not.toBe(original)
      expect(result.self).toBe(result)
      expect(result.list[1]).toBe(result.list)
      expect(schema.newContext().validate({ [key]: result })).toBe(true)
    })
  }

  it('cleans them in a blackbox array', function () {
    const { list }: any = schema.clean({ list: [createCircularObject()] })
    expect(list[0].self).toBe(list[0])
  })

  it('cleans them in a modifier', function () {
    const { $set }: any = schema.clean({ $set: { object: createCircularObject(), extra: 1 } })
    expect(Object.keys($set)).toEqual(['object'])
    expect($set.object.self).toBe($set.object)
  })

  it('cleans them without copying', function () {
    const object = createCircularObject()
    const doc = { extra: 1, object }
    schema.clean(doc, { mutate: true })
    expect(Object.keys(doc)).toEqual(['object'])
    expect(doc.object.self).toBe(object)

    schema.validator({ clean: true })(doc)
    expect(doc.object.self).toBe(object)
  })
})

it('keeps empty array items in blackbox fields when cleaning', function () {
  const list: number[] = []
  list[2] = 100
  const result: any = schema.clean({ list, object: { list } })
  for (const cleaned of [result.list, result.object.list]) {
    expect(cleaned.length).toBe(3)
    expect(Object.keys(cleaned)).toEqual(['2'])
  }
})
