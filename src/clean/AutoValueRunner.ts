import { escapePositionPiece, MongoObject } from 'mongo-object'

import { AutoValueContext, AutoValueFunction, FieldInfo } from '../types.js'
import { clone, createParentSchemaContext, getParentOfKey } from '../utility/index.js'

interface AutoValueRunnerOptions {
  closestSubschemaFieldName: string
  extendedAutoValueContext?: Record<string | number | symbol, unknown>
  func: AutoValueFunction
  isModifier: boolean
  isUpsert: boolean
  mongoObject: MongoObject
  subschemaFieldNames?: string[]
}

interface RunForPositionProps {
  key: string
  operator: string
  position: string
  value: any
}

function getFieldInfo<ValueType>(mongoObject: MongoObject, key: string): FieldInfo<ValueType> {
  const keyInfo = mongoObject.getInfoForKey(key) ?? {
    operator: null,
    value: undefined
  }
  return {
    ...keyInfo,
    isSet: keyInfo.value !== undefined
  }
}

export default class AutoValueRunner {
  doneKeys: string[] = []
  options: AutoValueRunnerOptions

  constructor(options: AutoValueRunnerOptions) {
    this.options = options
  }

  runForPosition({ key: affectedKey, operator, position, value }: RunForPositionProps): void {
    const {
      closestSubschemaFieldName,
      extendedAutoValueContext,
      func,
      isModifier,
      isUpsert,
      mongoObject,
      subschemaFieldNames = []
    } = this.options

    // If already called for this key, skip it
    if (this.doneKeys.includes(affectedKey)) return

    const fieldParentName = getParentOfKey(affectedKey, true)
    const parentFieldInfo = getFieldInfo<any>(mongoObject, fieldParentName.slice(0, -1))

    let doUnset = false

    if (Array.isArray(parentFieldInfo.value)) {
      const innerKey = affectedKey.split('.').slice(-1).pop()
      if (innerKey === undefined || isNaN(Number(innerKey))) {
        // parent is an array, but the key to be set is not an integer (see issue #80)
        return
      }
    }

    const genericKey = MongoObject.makeKeyGeneric(affectedKey) ?? affectedKey

    // Change generic keys to specific keys, which have the same number of pieces
    const keyPieces = affectedKey.split('.')
    const subschemaKeys = subschemaFieldNames.map((name) =>
      keyPieces.slice(0, name.split('.').length).join('.')
    )
    const schemaPrefix =
      subschemaKeys.length > 0 ? `${subschemaKeys[subschemaKeys.length - 1]}.` : ''

    const autoValueContext: AutoValueContext = {
      closestSubschemaFieldName:
        closestSubschemaFieldName.length > 0 ? closestSubschemaFieldName : null,
      field(fName: string) {
        // A leading dot used to be necessary within a subschema
        return getFieldInfo(mongoObject, schemaPrefix + fName.replace(/^\./, ''))
      },
      genericKey,
      isInArrayItemObject: getParentOfKey(genericKey).endsWith('.$'),
      isInSubObject: genericKey.includes('.'),
      isModifier,
      isUpsert,
      isSet: value !== undefined,
      key: affectedKey,
      obj: mongoObject.getObject(),
      operator,
      parentField() {
        return parentFieldInfo
      },
      parentSchema: createParentSchemaContext(
        (key) => getFieldInfo(mongoObject, key),
        subschemaKeys
      ),
      siblingField(fName: string) {
        return getFieldInfo(mongoObject, fieldParentName + fName)
      },
      unset() {
        doUnset = true
      },
      value,
      ...(extendedAutoValueContext ?? {})
    }

    const autoValue = func.call(autoValueContext, mongoObject.getObject())

    // Cleaning is synchronous, so a promise would be added to the object rather than its result
    if (typeof autoValue?.then === 'function') {
      // The error below is the one that matters
      Promise.resolve(autoValue).catch(() => {})
      throw new Error(
        `The autoValue function for "${affectedKey}" returned a promise, but autoValue functions must be synchronous. Get the value before cleaning and pass it in the "extendAutoValueContext" option instead.`
      )
    }

    // Update tracking of which keys we've run autovalue for
    this.doneKeys.push(affectedKey)

    if (doUnset && position != null) mongoObject.removeValueForPosition(position)

    if (autoValue === undefined) return

    // If the user's auto value is of the pseudo-modifier format, parse it
    // into operator and value.
    if (isModifier) {
      let op
      let newValue
      if (autoValue != null && typeof autoValue === 'object') {
        const avOperator = Object.keys(autoValue).find((avProp) => avProp.substring(0, 1) === '$')
        if (avOperator !== undefined) {
          op = avOperator
          newValue = autoValue[avOperator]
        }
      }

      // Add $set for updates and upserts if necessary. Keep this
      // above the "if (op)" block below since we might change op
      // in this line.
      if (op == null && position.slice(0, 1) !== '$') {
        op = '$set'
        newValue = autoValue
      }

      if (op != null) {
        // Update/change value
        mongoObject.removeValueForPosition(position)
        mongoObject.setValueForPosition(
          `${op}[${escapePositionPiece(affectedKey)}]`,
          clone(newValue)
        )
        return
      }
    }

    // Update/change value. Cloning is necessary in case it's an object, because
    // if we later set some keys within it, they'd be set on the original object, too.
    mongoObject.setValueForPosition(position, clone(autoValue))
  }
}
