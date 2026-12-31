import { expect } from 'expect'

import { SimpleSchema } from '../src/SimpleSchema.js'
import { toJsonSchema } from '../src/toJsonSchema.js'

function createCommentSchema(options = {}): SimpleSchema {
  const comment = new SimpleSchema(
    {
      text: String,
      likes: { type: SimpleSchema.Integer, defaultValue: 0 },
      extra: { type: Object, blackbox: true, optional: true }
    },
    options
  )
  return comment.extend({
    pinned: { type: comment, optional: true },
    replies: { type: Array, optional: true },
    'replies.$': comment
  })
}

function nest(levels: number, extraProps = {}): Record<string, any> {
  let result: Record<string, any> = { text: 'a', likes: 0, ...extraProps }
  for (let level = 0; level < levels; level++) {
    result = { text: 'a', likes: 0, ...extraProps, pinned: result }
  }
  return result
}

function getErrors(schema: SimpleSchema, obj: any, options = {}): string[][] {
  const context = schema.newContext()
  context.validate(obj, options)
  return context.validationErrors().map(({ name, type }) => [name, type])
}

const getNodeJsonSchema = (ref: string): object => ({
  type: 'object',
  properties: {
    name: { type: 'string' },
    children: { type: 'array', items: { $ref: ref } }
  },
  required: ['name'],
  additionalProperties: false
})

describe('recursive schemas (#94)', function () {
  it('cleans every level', function () {
    const comment = createCommentSchema()
    expect(
      comment.clean({
        text: ' a ',
        bad: 1,
        extra: { b: { c: ' ' } },
        replies: [{ text: 1, replies: [{ text: 'c', bad: 1, extra: { d: ' ' } }] }]
      })
    ).toEqual({
      text: 'a',
      likes: 0,
      extra: { b: { c: ' ' } },
      replies: [{ text: '1', likes: 0, replies: [{ text: 'c', likes: 0, extra: { d: ' ' } }] }]
    })
  })

  it('validates every level', function () {
    const comment = createCommentSchema()
    expect(getErrors(comment, nest(3))).toEqual([])
    expect(
      getErrors(comment, {
        text: 'a',
        likes: 0,
        replies: [{ text: 'b', likes: 0, pinned: { likes: 'x', bad: 1 } }]
      })
    ).toEqual([
      ['replies.0.pinned.likes', 'expectedType'],
      ['replies.0.pinned.bad', 'keyNotInSchema'],
      ['replies.0.pinned.text', 'required']
    ])
    expect(getErrors(comment, { likes: 0 }, { keys: ['text'] })).toEqual([['text', 'required']])
  })

  it('works with modifiers', function () {
    const comment = createCommentSchema()
    expect(comment.clean({ $push: { 'pinned.replies': { text: 1, bad: 1 } } })).toEqual({
      $push: { 'pinned.replies': { text: '1', likes: 0 } }
    })
    expect(
      getErrors(comment, { $set: { 'pinned.replies.0.text': 1 } }, { modifier: true })
    ).toEqual([['pinned.replies.0.text', 'expectedType']])
  })

  it('works when schemas are within each other', function () {
    const person = new SimpleSchema({ name: String })
    const company = new SimpleSchema({ title: String, owner: { type: person, optional: true } })
    person.extend({ company: { type: company, optional: true } })

    const obj = { name: 'a', company: { title: 'b', owner: { name: 'c', company: { title: 1 } } } }
    expect(getErrors(person, obj)).toEqual([['company.owner.company.title', 'expectedType']])
    expect(getErrors(person, person.clean(obj))).toEqual([])
  })

  it('works within another schema', function () {
    const post = new SimpleSchema({ comments: [createCommentSchema()] })
    expect(post.clean({ comments: [{ text: 'a', pinned: { text: 'b' } }] })).toEqual({
      comments: [{ text: 'a', likes: 0, pinned: { text: 'b', likes: 0 } }]
    })
  })

  it('works with additionalProperties', function () {
    const node = new SimpleSchema({ size: { type: Number, optional: true } })
    node.extend({ owner: { type: String, optional: true } }, { additionalProperties: node })
    expect(node.clean({ a: { size: '1', b: { size: '2' } } })).toEqual({
      a: { size: 1, b: { size: 2 } }
    })
    // `owner` is now an additional property, which must be an object at every level
    expect(getErrors(node.omit('owner'), { a: { owner: 'x' } })).toEqual([
      ['a.owner', 'expectedType']
    ])
  })

  it('runs autoValue functions with the correct context at every level', function () {
    const node = new SimpleSchema({
      name: String,
      path: {
        type: String,
        autoValue() {
          const parent = this.parentSchema?.field('path')
          return `${parent?.isSet === true ? parent.value : ''}/${this.field('name').value}`
        }
      }
    })
    node.extend({ child: { type: node, optional: true } })
    expect(node.clean({ name: 'a', child: { name: 'b', child: { name: 'c' } } })).toEqual({
      name: 'a',
      path: '/a',
      child: { name: 'b', path: '/a/b', child: { name: 'c', path: '/a/b/c' } }
    })
  })

  it('can look up keys at any level', function () {
    const comment = createCommentSchema()
    expect(comment.label('pinned.replies.0.text')).toBe('Text')
    expect(comment.allowsKey('pinned.pinned.extra.a')).toBe(true)
    expect(comment.allowsKey('pinned.pinned.bad')).toBe(false)
    expect(comment.objectKeys('replies.$.pinned')).toEqual([
      'text',
      'likes',
      'extra',
      'pinned',
      'replies'
    ])
    expect(Object.keys(comment.mergedSchema())).toEqual([
      'text',
      'likes',
      'extra',
      'pinned',
      'replies',
      'replies.$'
    ])
  })

  it('has its own references in a copy', function () {
    const comment = createCommentSchema()
    const obj = nest(2)
    for (const copy of [comment.clone(), comment.omit('extra'), comment.pick('text', 'pinned')]) {
      expect(copy.schema('pinned')?.type.definitions[0].type).toBe(copy)
    }
    expect(getErrors(comment.omit('likes'), obj)).toEqual([
      ['likes', 'keyNotInSchema'],
      ['pinned.likes', 'keyNotInSchema'],
      ['pinned.pinned.likes', 'keyNotInSchema']
    ])
    // The original has not changed
    expect(comment.schema('pinned')?.type.definitions[0].type).toBe(comment)
    expect(getErrors(comment, obj)).toEqual([])
  })

  it('throws an error if no object can be valid', function () {
    const node = new SimpleSchema({ name: String })
    expect(() => node.extend({ child: node })).toThrow('it must be optional')

    const a = new SimpleSchema({ name: String })
    const b = new SimpleSchema({ a })
    expect(() => a.extend({ b })).toThrow('it must be optional')
  })

  it('throws an error if a default value would add more levels', function () {
    const node = new SimpleSchema({ name: String })
    expect(() => node.extend({ child: { type: node, optional: true, defaultValue: {} } })).toThrow(
      '"child" cannot have a default value'
    )
  })

  it('does not look for missing keys forever', function () {
    const node = new SimpleSchema({ name: String })
    node.extend({ child: { type: node, optional: () => false } })
    expect(getErrors(node, { name: 'a' })).toEqual([['child', 'required']])
  })

  it('limits the number of levels', function () {
    const comment = createCommentSchema()
    expect(getErrors(comment, comment.clean(nest(100)))).toEqual([])
    expect(() => comment.clean(nest(101))).toThrow('more than 100 levels deep')
    expect(getErrors(comment, nest(101))[0][1]).toBe(SimpleSchema.ErrorTypes.MAX_DEPTH)

    const circular: Record<string, any> = nest(0)
    circular.pinned = circular
    circular.replies = [circular, circular]
    expect(() => comment.clean(circular)).toThrow('more than 100 levels deep')
    expect(getErrors(comment, circular)[0][1]).toBe(SimpleSchema.ErrorTypes.MAX_DEPTH)
  })

  it('has a maxDepth option', function () {
    const comment = createCommentSchema({ maxDepth: 2 })
    const context = comment.newContext()
    // Ignoring the error would make it look like the entire object is valid
    context.validate(nest(3), { ignore: ['maxDepth'] })
    expect(context.keyErrorMessage('pinned.pinned.pinned')).toBe(
      'Pinned is more than 2 levels deep'
    )
    expect(
      getErrors(comment, { $set: { 'pinned.pinned.pinned.text': 'a' } }, { modifier: true })
    ).toEqual([['pinned.pinned.pinned', 'maxDepth']])

    // Only the levels of the recursive schema count
    const post = new SimpleSchema({ comment })
    expect(getErrors(post, { comment: nest(2) })).toEqual([])
    expect(getErrors(post, { comment: nest(3) })).toEqual([
      ['comment.pinned.pinned.pinned', 'maxDepth']
    ])
  })

  it('is not exponentially slower with more levels', function () {
    this.timeout(2000)
    const a = new SimpleSchema({ name: String })
    const b = new SimpleSchema({ title: String })
    a.extend({ child: { type: SimpleSchema.oneOf(a, b), optional: true } })
    b.extend({ child: { type: SimpleSchema.oneOf(b, a), optional: true } })

    let obj: Record<string, any> = { bad: 1 }
    for (let level = 0; level < 60; level++) obj = { bad: 1, child: obj }
    expect(getErrors(a, obj).length).toBeGreaterThan(0)
    a.clean(obj)
  })

  it('converts to a JSON schema with references', function () {
    const node = new SimpleSchema({ name: String })
    node.extend({ children: { type: Array, optional: true }, 'children.$': node })

    const $schema = 'https://json-schema.org/draft/2020-12/schema'
    expect(toJsonSchema(node)).toEqual({ $schema, ...getNodeJsonSchema('#') })
    expect(toJsonSchema(new SimpleSchema({ root: node }))).toEqual({
      $schema,
      type: 'object',
      properties: { root: { $ref: '#/$defs/schema1' } },
      required: ['root'],
      additionalProperties: false,
      $defs: { schema1: getNodeJsonSchema('#/$defs/schema1') }
    })
  })
})
