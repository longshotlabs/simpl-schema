import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'
import { removePrototypePollutionKeys } from '../src/utility/index.js'

const unsafe = '"__proto__":{"isAdmin":true},"constructor":{"prototype":{"isAdmin":true}}'

const schema = new SimpleSchema({
  any: { type: SimpleSchema.Any, optional: true },
  data: { type: Object, blackbox: true, optional: true },
  list: { type: Array, blackbox: true, optional: true },
  name: { type: String, optional: true }
})

const documents = [
  [`{${unsafe},"name":"a"}`, { name: 'a' }],
  [`{"data":{${unsafe},"b":[{${unsafe},"c":1}]}}`, { data: { b: [{ c: 1 }] } }],
  [`{"any":{${unsafe},"b":1}}`, { any: { b: 1 } }],
  [`{"list":[{${unsafe},"b":1}]}`, { list: [{ b: 1 }] }]
] as const

const modifiers = [
  [`{"$set":{"data":{${unsafe},"b":1}}}`, { $set: { data: { b: 1 } } }],
  [
    '{"$set":{"data.__proto__.isAdmin":true,"data.constructor.prototype.isAdmin":true,"name":"a"}}',
    { $set: { name: 'a' } }
  ]
] as const

describe('prototype pollution', function () {
  for (const [json, expected] of [...documents, ...modifiers]) {
    const modifier = json.includes('$set')

    it(`clean removes unsafe keys from ${json}`, function () {
      expect(schema.clean(JSON.parse(json))).toStrictEqual(expected)
    })

    it(`clean with mutate removes unsafe keys from ${json}`, function () {
      const doc = JSON.parse(json)
      schema.clean(doc, { mutate: true })
      expect(doc).toStrictEqual(expected)
    })

    it(`validator with clean removes unsafe keys from ${json}`, function () {
      const doc = JSON.parse(json)
      schema.validator({ clean: true, modifier })(doc)
      expect(doc).toStrictEqual(expected)
    })
  }

  it('keeps similar keys that are safe', function () {
    const data = { constructor: 'Ferrari', my__proto__: 1, prototype: 2 }
    const doc = { data: { ...data } }
    removePrototypePollutionKeys(doc)
    expect(doc).toEqual({ data })
  })

  it('supports circular references and deep nesting', function () {
    const doc: Record<string, any> = JSON.parse(`{${unsafe}}`)
    doc.self = doc
    removePrototypePollutionKeys(doc)
    expect(Object.keys(doc)).toEqual(['self'])

    let deep: Record<string, any> = JSON.parse(`{${unsafe}}`)
    const innermost = deep
    for (let i = 0; i < 50000; i++) deep = { deep }
    removePrototypePollutionKeys(deep)
    expect(Object.keys(innermost)).toEqual([])
  })
})
