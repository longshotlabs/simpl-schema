import { expect } from 'expect'

import { SimpleSchema } from '../../src/SimpleSchema.js'
import { clone } from '../../src/utility/index.js'

class Id {
  bytes: Uint8Array

  constructor(bytes: Uint8Array) {
    this.bytes = bytes
  }

  get size(): number {
    return this.bytes.length
  }
}

describe('clone', function () {
  it('returns primitives and functions', function () {
    for (const value of [1, 'a', true, null, undefined, 1n, Symbol.iterator, clone]) {
      expect(clone(value)).toBe(value)
    }
  })

  it('copies nested objects and arrays', function () {
    const symbol = Symbol('test')
    const original = { a: [{ b: 1 }], c: { d: undefined }, [symbol]: { e: 1 } }
    const result = clone(original)
    expect(result).toEqual(original)
    expect(Object.keys(result.c)).toEqual(['d'])
    expect(result.a[0]).not.toBe(original.a[0])
    expect(result[symbol]).not.toBe(original[symbol])
  })

  it('keeps empty array items', function () {
    const original: number[] = []
    original[2] = 1
    const result = clone(original)
    expect(result.length).toBe(3)
    expect(0 in result).toBe(false)
  })

  it('copies built-in objects', function () {
    const regExp = /a/giu
    regExp.lastIndex = 2
    const original = {
      date: new Date(5),
      map: new Map([['a', { b: 1 }]]),
      regExp,
      set: new Set([1, 2])
    }
    const result = clone(original)
    expect(result).toEqual(original)
    expect(result.date).not.toBe(original.date)
    expect(result.map.get('a')).not.toBe(original.map.get('a'))
    expect([result.regExp.flags, result.regExp.lastIndex]).toEqual(['giu', 2])
  })

  it('copies binary data', function () {
    const { buffer } = new Uint8Array([9, 1, 2])
    for (const original of [
      new Uint8Array(buffer, 1),
      new Float64Array([1.5]),
      Buffer.from([1, 2]),
      new DataView(buffer, 1)
    ]) {
      const result = clone(original)
      expect(result).toEqual(original)
      expect(result.constructor).toBe(original.constructor)
      expect(result.buffer).not.toBe(original.buffer)
    }
  })

  it('keeps the prototype of class instances', function () {
    const original = new Id(new Uint8Array([1, 2]))
    const result = clone(original)
    expect(result).toBeInstanceOf(Id)
    expect(result.size).toBe(2)
    expect(result.bytes).not.toBe(original.bytes)
    expect(Object.getPrototypeOf(clone(Object.create(null)))).toBe(null)
  })

  it('supports circular and repeated references', function () {
    const shared = {}
    const original: Record<string, any> = { list: [], one: shared, two: shared }
    original.self = original
    original.list.push(original.list)
    const result = clone(original)
    expect(result.self).toBe(result)
    expect(result.list[0]).toBe(result.list)
    expect(result.one).toBe(result.two)
    expect(result.one).not.toBe(shared)
  })

  it('leaves out keys that could be used for prototype pollution', function () {
    const unsafe = '"__proto__":{"isAdmin":true},"constructor":{"prototype":{"isAdmin":true}}'
    const json = `{${unsafe},"toString":1,"a":[{${unsafe},"b":1}]}`
    for (const result of [clone(JSON.parse(json)), clone(JSON.parse(json)).a[0]]) {
      expect(Reflect.ownKeys(result)).toEqual([result.b === 1 ? 'b' : 'a'])
      expect(Object.getPrototypeOf(result)).toBe(Object.prototype)
      expect(result.isAdmin).toBe(undefined)
    }
    expect(({} as any).isAdmin).toBe(undefined)

    const withoutPrototype = Object.assign(Object.create(null), { a: 1 })
    Object.defineProperty(withoutPrototype, '__proto__', { enumerable: true, value: {} })
    expect(Reflect.ownKeys(clone(withoutPrototype))).toEqual(['a'])

    // Nothing within a blackbox object is validated, so cleaning needs to handle this
    const schema = new SimpleSchema({ data: { type: Object, blackbox: true } })
    const cleaned: any = schema.clean({ data: JSON.parse(`{${unsafe},"b":1}`) })
    expect(Reflect.ownKeys(cleaned.data)).toEqual(['b'])
    expect(Object.assign({}, cleaned.data).isAdmin).toBe(undefined)
  })

  it('keeps instance properties that override a class', function () {
    const original = new Id(new Uint8Array([1]))
    Object.defineProperty(original, 'size', { enumerable: true, value: 5 })
    expect(clone(original).size).toBe(5)
  })

  it('copies an object only once', function () {
    for (const value of [new Date(), /a/, new Uint8Array(1), new ArrayBuffer(1), {}, []]) {
      const [first, second] = clone([value, value])
      expect(first).toBe(second)
      expect(first).not.toBe(value)
      expect(first).toEqual(value)
    }
  })

  it('does not copy objects that rely on internal state (#268)', function () {
    const original = { promise: Promise.resolve(), url: new URL('https://example.com/a') }
    const result = clone(original)
    expect(result.promise).toBe(original.promise)
    expect(result.url).toBe(original.url)

    // This is how DOM elements behave. They also refer to other elements that refer back to them.
    const elementPrototype = {
      get [Symbol.toStringTag]() {
        return 'HTMLDivElement'
      }
    }
    const element = Object.create(elementPrototype, {
      parentNode: {
        enumerable: true,
        get() {
          throw new TypeError('Illegal invocation')
        }
      }
    })
    const schema = new SimpleSchema({
      any: SimpleSchema.Any,
      element: { type: Object, blackbox: true }
    })
    expect(schema.clean({ any: element, element, extra: 1 })).toStrictEqual({
      any: element,
      element
    })
  })
})
