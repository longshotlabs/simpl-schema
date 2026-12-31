import { MongoObject } from 'mongo-object'

import { SimpleSchema } from '../../SimpleSchema.js'
import { TypeValidatorContext, ValidationErrorResult } from '../../types.js'
import { bitOperations } from '../../utility/index.js'

/**
 * Checks the value for a field in the $bit operator, such as `{ and: 3, or: 4 }`. The numbers are
 * not the new value of the field, so they aren't compared with limits such as `min` and `max`.
 */
export default function checkBitValue(
  def: TypeValidatorContext['definition'],
  value: unknown
): ValidationErrorResult | undefined {
  if (MongoObject.isBasicObject(value)) {
    const operations = Object.entries(value as Record<string, unknown>)
    if (
      operations.length > 0 &&
      operations.every(
        ([operation, operand]) => bitOperations.has(operation) && isValidOperand(def.type, operand)
      )
    ) {
      return
    }
  }
  return { type: SimpleSchema.ErrorTypes.EXPECTED_TYPE, dataType: 'Integer' }
}

function isValidOperand(type: unknown, operand: unknown): boolean {
  if (type === SimpleSchema.Any) return true
  if (type === Number || type === SimpleSchema.Integer) return Number.isInteger(operand)

  // The type may be a class for integers, such as `Long` from the `bson` package
  return (
    typeof type === 'function' &&
    type !== Object &&
    type !== Array &&
    type !== Date &&
    operand instanceof type
  )
}
