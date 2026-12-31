import { SimpleSchema } from '../../SimpleSchema.js'
import { SchemaKeyDefinition, ValidationErrorResult } from '../../types.js'

export default function checkStringValue(
  def: SchemaKeyDefinition,
  value: string
): ValidationErrorResult | undefined {
  // Is it a String?
  if (typeof value !== 'string') {
    return { type: SimpleSchema.ErrorTypes.EXPECTED_TYPE, dataType: 'String' }
  }

  // `max` and `min` are the older names for these
  const max = (def.maxLength ?? def.max) as number | null | undefined
  const min = (def.minLength ?? def.min) as number | null | undefined

  // Is the string too long?
  if (max != null && max < value.length) {
    return { type: SimpleSchema.ErrorTypes.MAX_STRING, max }
  }

  // Is the string too short?
  if (min != null && min > value.length) {
    return { type: SimpleSchema.ErrorTypes.MIN_STRING, min }
  }

  // Does the string match the regular expression?
  if (
    (def.skipRegExCheckForEmptyStrings !== true || value !== '') &&
    def.regEx instanceof RegExp &&
    !def.regEx.test(value)
  ) {
    return {
      type: SimpleSchema.ErrorTypes.FAILED_REGULAR_EXPRESSION,
      regExp: def.regEx.toString()
    }
  }

  // If regEx is an array of regular expressions, does the string match all of them?
  if (Array.isArray(def.regEx)) {
    let regExError: ValidationErrorResult | undefined
    def.regEx.every((re) => {
      if (!re.test(value)) {
        regExError = {
          type: SimpleSchema.ErrorTypes.FAILED_REGULAR_EXPRESSION,
          regExp: re.toString()
        }
        return false
      }
      return true
    })
    if (regExError !== undefined) return regExError
  }
}
