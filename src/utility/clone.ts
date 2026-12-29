/**
 * Deep clones a value. This differs from the built-in `structuredClone` because it keeps the
 * prototypes of class instances, such as a MongoDB `ObjectId`, and it allows functions.
 *
 * Other built-in objects, such as DOM elements, promises, and URLs, can't be copied by copying
 * their properties, so they are not cloned. The clone refers to the same object.
 *
 * Keys that could be used for prototype pollution are left out. See `isUnsafeKey`.
 *
 * @param value The value to clone, which may contain circular references
 * @returns The clone
 */
export function clone<ValueType>(value: ValueType): ValueType {
  return cloneValue(value, new Map())
}

function cloneValue(value: any, clones: Map<object, unknown>): any {
  if (value === null || typeof value !== 'object') return value

  const existingClone = clones.get(value)
  if (existingClone !== undefined) return existingClone

  if (Array.isArray(value)) {
    // Set the length because there may be empty items
    const result: unknown[] = []
    result.length = value.length
    clones.set(value, result)
    return copyProperties(value, result, clones)
  }

  if (ArrayBuffer.isView(value)) {
    const result = cloneBinary(value)
    clones.set(value, result)
    return result
  }

  switch (Object.prototype.toString.call(value)) {
    case '[object ArrayBuffer]': {
      const result = value.slice(0)
      clones.set(value, result)
      return result
    }

    case '[object Date]': {
      const result = new Date(value.getTime())
      clones.set(value, result)
      return result
    }

    case '[object RegExp]': {
      const result = new RegExp(value.source, value.flags)
      result.lastIndex = value.lastIndex
      clones.set(value, result)
      return result
    }

    case '[object Map]': {
      const result = new Map()
      clones.set(value, result)
      for (const [key, item] of value) {
        result.set(cloneValue(key, clones), cloneValue(item, clones))
      }
      return result
    }

    case '[object Set]': {
      const result = new Set()
      clones.set(value, result)
      for (const item of value) result.add(cloneValue(item, clones))
      return result
    }

    // Plain objects and instances of most classes
    case '[object Object]':
    case '[object Arguments]': {
      const result = Object.create(Object.getPrototypeOf(value))
      clones.set(value, result)
      return copyProperties(value, result, clones)
    }

    default:
      return value
  }
}

/**
 * The value may be from an untrusted source, such as parsed JSON. If the clone had a `__proto__`
 * key, then copying the clone's properties to another object could replace that object's
 * prototype. For plain objects, this also excludes `constructor`, which can be used to reach
 * `Object.prototype`, and keys such as `toString` that would replace built-in methods.
 */
function isUnsafeKey(key: string | symbol, target: object, isPlainObject: boolean): boolean {
  return key === '__proto__' || (isPlainObject && key in target)
}

function copyProperties(source: any, target: any, clones: Map<object, unknown>): any {
  const prototype = Object.getPrototypeOf(target)
  const isPlainObject = prototype !== null && Object.getPrototypeOf(prototype) === null

  for (const key of Reflect.ownKeys(source)) {
    if (!Object.prototype.propertyIsEnumerable.call(source, key)) continue
    if (isUnsafeKey(key, target, isPlainObject)) continue

    const result = cloneValue(source[key], clones)
    if (!isPlainObject && key in target) {
      // Assigning the value could call an inherited setter
      Object.defineProperty(target, key, {
        configurable: true,
        enumerable: true,
        value: result,
        writable: true
      })
    } else {
      target[key] = result
    }
  }
  return target
}

function cloneBinary(value: ArrayBufferView): ArrayBufferView {
  if (value instanceof DataView) {
    const { buffer, byteLength, byteOffset } = value
    return new DataView(buffer.slice(byteOffset, byteOffset + byteLength))
  }
  // Works for all typed arrays. A Node.js Buffer has its own `slice`, which does not copy the data.
  return Uint8Array.prototype.slice.call(value)
}
