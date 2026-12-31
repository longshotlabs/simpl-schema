import { escapePositionPiece, MongoObject } from 'mongo-object'

import { getLastPartOfKey, getParentOfKey } from '../utility/index.js'

// The items for these are conditions or must match exactly, so nothing should be added to them
const operatorsThatRemoveItems = ['$pull', '$pullAll']

interface GetPositionsForAutoValueProps {
  fieldName: string
  isModifier?: boolean
  isUpsert?: boolean
  mongoObject: MongoObject
  updateKeys?: UpdateKey[]
}

interface PositionInfo {
  key: string
  operator: string | null
  position: string
}

export interface UpdateKey {
  createsObjects: boolean
  genericKey: string
  key: string
}

// These do not create the parent objects of a key that does not exist
const operatorsThatDoNotCreate = ['$unset', '$pull', '$pullAll', '$pop']

/**
 * @returns Info about each key that a MongoDB modifier updates, such as `a.0.b` for
 *   `{ $set: { 'a.0.b': { c: 1 } } }`
 */
export function getUpdateKeys(mongoObject: MongoObject): UpdateKey[] {
  const updateKeys: UpdateKey[] = []
  for (const [operator, value] of Object.entries(mongoObject.getObject())) {
    if (!operator.startsWith('$') || typeof value !== 'object' || value === null) continue
    for (const key of Object.keys(value)) {
      const genericKey = MongoObject.makeKeyGeneric(key)
      if (genericKey === null) continue
      updateKeys.push({
        createsObjects: !operatorsThatDoNotCreate.includes(operator),
        genericKey,
        key
      })
    }
  }
  return updateKeys
}

/**
 * A position is a place in the object where this field exists.
 * If no arrays are involved, then every field/key has at most 1 position.
 * If arrays are involved, then a field could have potentially unlimited positions.
 *
 * For example, the key 'a.b.$.c` would have these positions:
 *   `a[b][0][c]`
 *   `a[b][1][c]`
 *   `a[b][2][c]`
 *
 * For this object:
 * {
 *   a: {
 *     b: [
 *       { c: 1 },
 *       { c: 1 },
 *       { c: 1 },
 *     ],
 *   },
 * }
 *
 * To make matters more complicated, we want to include not only the existing positions
 * but also the positions that might exist due to their parent object existing or their
 * parent object being auto-created by a MongoDB modifier that implies it.
 */
export default function getPositionsForAutoValue({
  fieldName,
  isModifier,
  isUpsert,
  mongoObject,
  updateKeys = []
}: GetPositionsForAutoValueProps): PositionInfo[] {
  // Positions for this field
  const positions = mongoObject.getPositionsInfoForGenericKey(fieldName)

  // If the field is an object and will be created by MongoDB,
  // we don't need (and can't have) a value for it
  if (isModifier === true && mongoObject.getPositionsThatCreateGenericKey(fieldName).length > 0) {
    return positions
  }

  // For simple top-level fields, just add an undefined would-be position
  // if there isn't a real position.
  if (!fieldName.includes('.') && positions.length === 0) {
    positions.push({
      key: fieldName,
      // @ts-expect-error incorrect type in mongo-object package
      value: undefined,
      operator: isModifier === true ? '$set' : null,
      position:
        isModifier === true
          ? `$set[${escapePositionPiece(fieldName)}]`
          : escapePositionPiece(fieldName)
    })
    return positions
  }

  const isWithinUpdatedItems = isModifier === true && fieldName.split('.').includes('$')
  const parentPath = getParentOfKey(fieldName)
  const lastPart = getLastPartOfKey(fieldName, parentPath)
  const lastPartWithBraces = escapePositionPiece(lastPart).replace(/\./g, '][')
  const parentPositions = mongoObject.getPositionsInfoForGenericKey(parentPath)

  if (parentPositions.length > 0) {
    parentPositions.forEach((info) => {
      const childPosition = `${info.position}[${lastPartWithBraces}]`
      if (positions.find((i) => i.position === childPosition) == null) {
        // MongoObject does not list positions within blackbox objects,
        // so there may already be a value here
        const value = mongoObject.getValueForPosition(childPosition)
        if (
          value === undefined &&
          info.operator !== null &&
          operatorsThatRemoveItems.includes(info.operator)
        ) {
          return
        }
        positions.push({
          key: `${info.key}.${lastPart}`,
          // @ts-expect-error incorrect type in mongo-object package
          value,
          operator: info.operator,
          position: childPosition
        })
      }
    })
  } else if (!isWithinUpdatedItems && parentPath.slice(-2) !== '.$') {
    // positions that will create parentPath
    const parentPieceCount = parentPath.split('.').length
    mongoObject.getPositionsThatCreateGenericKey(parentPath).forEach((info) => {
      // Only a modifier has these. The parent is generic, but the new key must be specific.
      const specificParentPath = info.key.split('.').slice(0, parentPieceCount).join('.')
      const key = `${specificParentPath}.${lastPart}`
      const wouldBePosition = `$set[${escapePositionPiece(key)}]`
      if (positions.find((item) => item.position === wouldBePosition) == null) {
        positions.push({
          key,
          // @ts-expect-error incorrect type in mongo-object package
          value: undefined,
          operator: '$set',
          position: wouldBePosition
        })
      }
    })
  }

  // For a field within array items, add a would-be position for each item that has something
  // else updated. We can't know which other items there are.
  if (isWithinUpdatedItems) {
    if (lastPart === '$') return positions
    const parentPieceCount = parentPath.split('.').length
    const doneKeys = new Set(positions.map((info) => info.key))
    // MongoDB does not allow updating both a key and something within it
    for (const { genericKey, key } of updateKeys) {
      if (genericKey.startsWith(`${fieldName}.`)) {
        doneKeys.add(
          key
            .split('.')
            .slice(0, parentPieceCount + 1)
            .join('.')
        )
      }
    }
    for (const { createsObjects, genericKey, key: updateKey } of updateKeys) {
      if (!genericKey.startsWith(`${parentPath}.`)) continue
      // An upsert might insert, and then there is no item unless the update creates it
      if (isUpsert === true && !createsObjects) continue
      const key = `${updateKey.split('.').slice(0, parentPieceCount).join('.')}.${lastPart}`
      if (doneKeys.has(key)) continue
      doneKeys.add(key)
      positions.push({
        key,
        // @ts-expect-error incorrect type in mongo-object package
        value: undefined,
        operator: '$set',
        position: `$set[${escapePositionPiece(key)}]`
      })
    }
    return positions
  }

  // If we made it this far, we still want to call the autoValue
  // function once for the field, so we'll add a would-be position for it.
  if (
    positions.length === 0 &&
    parentPositions.length === 0 &&
    isModifier === true &&
    isUpsert !== true
  ) {
    positions.push({
      key: fieldName,
      // @ts-expect-error incorrect type in mongo-object package
      value: undefined,
      operator: '$set',
      position: `$set[${escapePositionPiece(fieldName)}]`
    })
  }

  return positions
}
