import { SimpleSchema } from '../../SimpleSchema.js'
import { SchemaKeyDefinition, ValidationErrorResult } from '../../types.js'
import { calculatingOperators } from '../../utility/index.js'

export default function checkNumberValue(
  def: SchemaKeyDefinition,
  value: number,
  op: string | null,
  expectsInteger: boolean
): ValidationErrorResult | undefined {
  // Is it a valid number?
  if (typeof value !== 'number' || isNaN(value)) {
    return {
      type: SimpleSchema.ErrorTypes.EXPECTED_TYPE,
      dataType: expectsInteger ? 'Integer' : 'Number'
    }
  }

  // We don't know the new value when an operator such as $inc calculates it
  const isValueKnown = !calculatingOperators.has(op)

  // If we know the new value, is it less than the maximum value?
  if (
    isValueKnown &&
    def.max !== null &&
    (def.exclusiveMax === true ? (def.max as number) <= value : (def.max as number) < value)
  ) {
    return {
      type:
        def.exclusiveMax === true
          ? SimpleSchema.ErrorTypes.MAX_NUMBER_EXCLUSIVE
          : SimpleSchema.ErrorTypes.MAX_NUMBER,
      max: def.max
    }
  }

  // If we know the new value, is it more than the minimum value?
  if (
    isValueKnown &&
    def.min !== null &&
    (def.exclusiveMin === true ? (def.min as number) >= value : (def.min as number) > value)
  ) {
    return {
      type:
        def.exclusiveMin === true
          ? SimpleSchema.ErrorTypes.MIN_NUMBER_EXCLUSIVE
          : SimpleSchema.ErrorTypes.MIN_NUMBER,
      min: def.min
    }
  }

  // Is it an integer if we expect an integer?
  if (expectsInteger && !Number.isInteger(value)) {
    return { type: SimpleSchema.ErrorTypes.MUST_BE_INTEGER }
  }
}
