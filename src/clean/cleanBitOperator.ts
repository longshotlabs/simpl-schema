import { MongoObject } from 'mongo-object'

import { SimpleSchema } from '../SimpleSchema.js'
import { CleanOptions } from '../types.js'
import { bitOperations } from '../utility/index.js'
import convertToProperType from './convertToProperType.js'

/**
 * Cleans the $bit operator in a modifier. It's different from other operators because the
 * value for a field is an object that has bitwise operations as the keys, such as
 * `{ $bit: { flags: { and: 3, or: 4 } } }`.
 *
 * @param ss A SimpleSchema instance
 * @param fields The value of the $bit operator. This is changed.
 * @param options Clean options
 */
export default function cleanBitOperator(
  ss: SimpleSchema,
  fields: Record<string, unknown>,
  { autoConvert, filter }: CleanOptions
): void {
  for (const [key, operations] of Object.entries(fields)) {
    const genericKey = MongoObject.makeKeyGeneric(key)
    if (genericKey === null) continue

    if (filter === true && !ss.allowsKey(genericKey)) {
      delete fields[key]
      continue
    }

    if (!MongoObject.isBasicObject(operations)) continue
    const operationsObject = operations as Record<string, unknown>

    for (const [operation, value] of Object.entries(operationsObject)) {
      if (!bitOperations.has(operation)) {
        if (filter !== true) continue
        delete operationsObject[operation]
        if (Object.keys(operationsObject).length === 0) delete fields[key]
      } else if (autoConvert === true) {
        const numberType = ss
          .schema(genericKey)
          ?.type.definitions.find(({ type }) => type === Number || type === SimpleSchema.Integer)
        if (numberType !== undefined) {
          operationsObject[operation] = convertToProperType(value, numberType.type)
        }
      }
    }
  }
}
