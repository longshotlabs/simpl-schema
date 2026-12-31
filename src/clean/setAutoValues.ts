import { MongoObject } from 'mongo-object'

import { AutoValueFunctionDetails, CustomAutoValueContext } from '../types.js'
import AutoValueRunner from './AutoValueRunner.js'
import getPositionsForAutoValue, { getUpdateKeys } from './getPositionsForAutoValue.js'

/**
 * @method sortAutoValueFunctions
 * @private
 * @param autoValueFunctions - Array of objects to be sorted
 * @returns Sorted array
 *
 * Stable sort of the autoValueFunctions (preserves order at the same field depth).
 */
export function sortAutoValueFunctions(
  autoValueFunctions: AutoValueFunctionDetails[]
): AutoValueFunctionDetails[] {
  const defaultFieldOrder = autoValueFunctions.reduce<Record<string, number>>(
    (acc, { fieldName }, index) => {
      acc[fieldName] = index
      return acc
    },
    {}
  )

  // Sort by how many dots each field name has, asc, such that we can auto-create
  // objects and arrays before we run the autoValues for properties within them.
  // Fields of the same level (same number of dots) preserve should order from the original array.
  // Preserve the in-place sorting behavior for callers.
  // oxlint-disable-next-line unicorn/no-array-sort
  return autoValueFunctions.sort((a, b) => {
    const depthDiff = a.fieldName.split('.').length - b.fieldName.split('.').length
    return depthDiff === 0
      ? defaultFieldOrder[a.fieldName] - defaultFieldOrder[b.fieldName]
      : depthDiff
  })
}

/**
 * @method setAutoValues
 * @private
 * @param autoValueFunctions - An array of objects with func, fieldName, and closestSubschemaFieldName props
 * @param mongoObject
 * @param [isModifier=false] - Is it a modifier doc?
 * @param [extendedAutoValueContext] - Object that will be added to the context when calling each autoValue function
 *
 * Updates doc with automatic values from autoValue functions or default
 * values from defaultValue. Modifies the referenced object in place.
 */
function setAutoValues(
  autoValueFunctions: AutoValueFunctionDetails[],
  mongoObject: MongoObject,
  isModifier: boolean,
  isUpsert: boolean,
  extendedAutoValueContext?: CustomAutoValueContext
): void {
  const sortedAutoValueFunctions = sortAutoValueFunctions(autoValueFunctions)

  // Automatic values are added only to items that are already being updated,
  // so there is no need to include the keys that we add below
  const updateKeys = isModifier ? getUpdateKeys(mongoObject) : []

  sortedAutoValueFunctions.forEach((details) => {
    const { func, fieldName, closestSubschemaFieldName, subschemaFieldNames } = details
    const avRunner = new AutoValueRunner({
      closestSubschemaFieldName,
      extendedAutoValueContext,
      func,
      isModifier,
      isUpsert,
      mongoObject,
      subschemaFieldNames
    })

    const positions = getPositionsForAutoValue({
      fieldName,
      isModifier,
      isUpsert,
      mongoObject,
      updateKeys
    })

    // Run the autoValue function once for each place in the object that
    // has a value or that potentially should.
    // @ts-expect-error
    positions.forEach(avRunner.runForPosition.bind(avRunner))
  })
}

export default setAutoValues
