import { MongoObject } from 'mongo-object'

import cleanBitOperator from './clean/cleanBitOperator.js'
import convertToProperType from './clean/convertToProperType.js'
import { hasCleaners, runCleaners } from './clean/customCleaners.js'
import setAutoValues from './clean/setAutoValues.js'
import { SimpleSchema } from './SimpleSchema.js'
import { CleanOptions, NodeContext, SchemaKeyDefinitionWithOneType } from './types.js'
import {
  clone,
  createMongoObject,
  findRecursivePlaces,
  getRecursiveAutoValues,
  isEmptyObject,
  isRecursive,
  looksLikeModifier,
  removePrototypePollutionKeys
} from './utility/index.js'
import { isValueTypeValid } from './validation/typeValidator/index.js'

// These have values that are not cleaned the same way as the values of other operators
const operatorsToIgnoreValue = ['$unset', '$currentDate', '$bit']
const operatorsThatSetValue = ['$set', '$setOnInsert', '$push', '$addToSet']

function log(message: string): void {
  if (SimpleSchema.debug === true) {
    console.debug(message)
  }
}

/**
 * Is there a list of allowed values that does not include this value? Always
 * `false` when the list is a function because it may need validation context.
 */
function isDisallowedValue(
  allowedValues: SchemaKeyDefinitionWithOneType['allowedValues'],
  value: unknown
): boolean {
  if (allowedValues instanceof Set) return !allowedValues.has(value)
  return Array.isArray(allowedValues) && !allowedValues.includes(value)
}

/**
 * Cleans a document or modifier object. By default, will filter, automatically
 * type convert where possible, and inject automatic/default values. Use the options
 * to skip one or more of these.
 *
 * @param ss A SimpleSchema instance
 * @param doc Document or modifier to clean. Referenced object will be modified in place.
 * @param options Clean options
 * @returns The modified doc.
 */
function clean(
  ss: SimpleSchema,
  doc: Record<string | number | symbol, unknown>,
  options: CleanOptions = {}
): Record<string | number | symbol, unknown> {
  // By default, doc will be filtered and auto-converted
  const cleanOptions = {
    isUpsert: false,
    // @ts-expect-error okay to use internal within the pkg
    ...ss._cleanOptions,
    ...options
  }
  cleanOptions.isModifier ??= looksLikeModifier(doc, ss)

  Object.getOwnPropertyNames(cleanOptions).forEach((opt) => {
    if (!SimpleSchema.supportedCleanOptions.has(opt)) {
      console.warn(`Unsupported "${opt}" option passed to SimpleSchema clean`)
    }
  })

  // Clone so we do not mutate
  const cleanDoc = cleanOptions.mutate === true ? doc : clone(doc)

  // Cloning leaves these keys out, so this is needed only when we clean the original object
  if (cleanOptions.mutate === true) removePrototypePollutionKeys(doc)
  if (cleanOptions.mongoObject != null) {
    removePrototypePollutionKeys(cleanOptions.mongoObject.getObject())
  }

  const hasRecursiveSchema = isRecursive(ss)
  if (hasRecursiveSchema) {
    // Do this first because everything else is slower when there are more levels
    const { tooDeep } = findRecursivePlaces(
      ss,
      cleanOptions.mongoObject?.getObject() ?? cleanDoc,
      cleanOptions.isModifier
    )
    if (tooDeep !== null) {
      throw new Error(
        `The object can't be cleaned because it is more than ${tooDeep.maxDepth} levels deep. Use the "maxDepth" schema option to change the limit.`
      )
    }
  }

  const mongoObject =
    cleanOptions.mongoObject ?? createMongoObject(cleanDoc, ss, cleanOptions.isModifier)

  const hasCustomCleaners = hasCleaners(ss)

  // Clean loop
  if (
    hasCustomCleaners ||
    cleanOptions.filter === true ||
    cleanOptions.autoConvert === true ||
    cleanOptions.removeDisallowedValues === true ||
    cleanOptions.removeEmptyStrings === true ||
    cleanOptions.removeNulls === true ||
    cleanOptions.trimStrings === true
  ) {
    const removedPositions: string[] = [] // For removing now-empty objects after

    // Remove a value that is considered empty
    const removeEmptyValue = (node: NodeContext): void => {
      // For a document, we remove any fields that are being set to an empty value
      node.remove()
      // For a modifier, we $unset any fields that are being set to an empty value.
      // But only if we're not already within an entire object that is being set.
      if (node.operator === '$set') {
        const matches = node.position.match(/\[/g)
        if (matches !== null && matches.length < 2) {
          mongoObject.setValueForPosition(node.position.replace('$set', '$unset'), '')
        }
      }
    }

    mongoObject.forEachNode(
      function eachNode(this: NodeContext) {
        // The value of a $unset is irrelevant, so no point in cleaning it.
        // Also we do not care if fields not in the schema are unset.
        // Other operators also have values that we wouldn't want to clean.
        if (operatorsToIgnoreValue.includes(this.operator)) return

        const gKey = this.genericKey
        if (gKey == null) return

        // Leave everything in a blackbox array as is
        if (ss.keyIsInBlackBoxArray(gKey)) return

        let val = this.value
        if (val === undefined) return

        // Filter out props if necessary
        if (
          (cleanOptions.filter === true && !ss.allowsKey(gKey)) ||
          (cleanOptions.removeNullsFromArrays === true && this.isArrayItem && val === null)
        ) {
          // XXX Special handling for $each; maybe this could be made nicer
          if (cleanOptions.isModifier && this.position.slice(-7) === '[$each]') {
            mongoObject.removeValueForPosition(this.position.slice(0, -7))
            removedPositions.push(this.position.slice(0, -7))
          } else {
            this.remove()
            removedPositions.push(this.position)
          }
          log(
            `SimpleSchema.clean: filtered out value that would have affected key "${gKey}", which is not allowed by the schema`
          )
          return // no reason to do more
        }

        const outerDef = ss.schema(gKey)
        const defs = outerDef?.type.definitions
        const def = defs?.[0]

        // Auto-convert values if requested and if possible
        if (
          cleanOptions.autoConvert === true &&
          defs !== undefined &&
          def != null &&
          !isValueTypeValid(defs, val, this.operator)
        ) {
          // Use the first type that results in a valid value
          const convertedValues = defs.map(({ type }) => convertToProperType(val, type))
          const newVal =
            convertedValues.find((converted) => isValueTypeValid(defs, converted, this.operator)) ??
            convertedValues[0]
          if (newVal !== undefined && newVal !== val) {
            log(
              `SimpleSchema.clean: auto-converted value ${String(val)} from ${typeof val} to ${typeof newVal} for ${gKey}`
            )
            val = newVal
            this.updateValue(newVal)
          }
        }

        // Run custom cleaners before the steps below so that those apply to the new values, too
        if (
          hasCustomCleaners &&
          (this.operator == null || operatorsThatSetValue.includes(this.operator))
        ) {
          const newVal = runCleaners(ss, {
            genericKey: gKey,
            isModifier: cleanOptions.isModifier === true,
            key: this.key,
            operator: this.operator,
            value: val
          })
          if (newVal !== val) {
            val = newVal
            this.updateValue(newVal)
          }
        }

        // Clean string values
        if (typeof val === 'string') {
          // Trim strings if
          // 1. The trimStrings option is `true` AND
          // 2. The field is not in the schema OR is in the schema with `trim` !== `false`
          if (cleanOptions.trimStrings === true && def?.trim !== false) {
            val = val.trim()
            this.updateValue(val)
          }

          // Remove empty strings if
          // 1. The removeEmptyStrings option is `true` AND
          // 2. The value is in a normal object or in the $set part of a modifier
          // 3. The value is an empty string.
          if (
            cleanOptions.removeEmptyStrings === true &&
            (this.operator == null || this.operator === '$set') &&
            val.length === 0
          ) {
            removeEmptyValue(this)
            return
          }
        }

        // Remove nulls, but not from arrays because that would move the other items
        if (
          cleanOptions.removeNulls === true &&
          val === null &&
          !this.isArrayItem &&
          (this.operator == null || this.operator === '$set')
        ) {
          removeEmptyValue(this)
          return
        }

        // Remove values that are not allowed
        if (
          cleanOptions.removeDisallowedValues === true &&
          (this.operator == null || operatorsThatSetValue.includes(this.operator)) &&
          val !== null &&
          defs !== undefined &&
          defs.every(({ allowedValues }) => isDisallowedValue(allowedValues, val))
        ) {
          this.remove()
        }
      },
      { endPointsOnly: false }
    )

    // Remove any objects that are now empty after filtering
    removedPositions.forEach((removedPosition) => {
      const lastBrace = removedPosition.lastIndexOf('[')
      if (lastBrace !== -1) {
        const removedPositionParent = removedPosition.slice(0, lastBrace)
        const value = mongoObject.getValueForPosition(removedPositionParent)
        if (isEmptyObject(value)) {
          mongoObject.removeValueForPosition(removedPositionParent)
        }
      }
    })

    const bitFields = cleanOptions.isModifier === true ? mongoObject.getObject()?.$bit : undefined
    if (MongoObject.isBasicObject(bitFields)) {
      cleanBitOperator(ss, bitFields as Record<string, unknown>, cleanOptions)
    }

    mongoObject.removeArrayItems()
  }

  // Set automatic values
  if (cleanOptions.getAutoValues === true) {
    const autoValueFunctions = ss.autoValueFunctions()
    if (hasRecursiveSchema) {
      const { places } = findRecursivePlaces(ss, mongoObject.getObject(), cleanOptions.isModifier)
      autoValueFunctions.push(...getRecursiveAutoValues(places))
    }
    setAutoValues(
      autoValueFunctions,
      mongoObject,
      cleanOptions.isModifier || false,
      cleanOptions.isUpsert || false,
      cleanOptions.extendAutoValueContext
    )
  }

  // Ensure we don't have any operators set to an empty object
  // since MongoDB 2.6+ will throw errors.
  if (cleanOptions.isModifier) {
    Object.keys(cleanDoc ?? {}).forEach((op) => {
      const operatorValue = cleanDoc[op]
      if (
        typeof operatorValue === 'object' &&
        operatorValue !== null &&
        isEmptyObject(operatorValue as Record<string, unknown>)
      ) {
        delete cleanDoc[op]
      }
    })
  }

  return cleanDoc
}

export default clean
