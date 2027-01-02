import { SimpleSchema } from '../SimpleSchema.js'
import { ValidatorContext } from '../types.js'
import { calculatingOperators } from '../utility/index.js'

function allowedValuesValidator(this: ValidatorContext): undefined | true | string {
  if (!this.valueShouldBeChecked) return

  // We don't know the new value when an operator such as $inc calculates it
  if (calculatingOperators.has(this.operator)) return

  const { allowedValues } = this.definition
  if (allowedValues == null) return

  let isAllowed
  // set defined in scope and allowedValues is its instance
  if (typeof Set === 'function' && allowedValues instanceof Set) {
    isAllowed = (allowedValues as Set<any>).has(this.value)
  } else {
    isAllowed = (allowedValues as any[]).includes(this.value)
  }

  return isAllowed ? true : SimpleSchema.ErrorTypes.VALUE_NOT_ALLOWED
}

export default allowedValuesValidator
