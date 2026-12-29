/**
 * Checks whether a property could be used for prototype pollution if an app later merges the
 * object into another one or uses the key as a path. This also checks each part of keys that
 * have dots because modifiers use them as paths.
 *
 * A `constructor` property is a problem only when used to reach `prototype`, so an unrelated
 * value such as `{ constructor: 'Ferrari' }` is allowed.
 *
 * @param key The property name
 * @param value The property value
 * @returns True if the property is unsafe
 */
export function isPrototypePollutionKey(key: string | symbol, value: unknown): boolean {
  if (typeof key !== 'string') return false

  // Check for the names first because this runs for every property
  if (key.includes('__proto__') && key.split('.').includes('__proto__')) return true
  if (!key.includes('constructor')) return false

  const pieces = key.split('.')
  if (pieces.some((piece, index) => piece === 'constructor' && pieces[index + 1] === 'prototype')) {
    return true
  }
  return (
    pieces[pieces.length - 1] === 'constructor' &&
    typeof value === 'object' &&
    value !== null &&
    Object.keys(value).some((innerKey) => innerKey.split('.')[0] === 'prototype')
  )
}

/**
 * Removes properties that could be used for prototype pollution from an object and everything
 * within it. This changes the object. It's needed only for objects that are not cloned because
 * `clone` also leaves these out.
 *
 * @param value The object to check
 */
export function removePrototypePollutionKeys(value: unknown): void {
  const seen = new Set<unknown>()
  // This is not recursive so that it can't exceed the maximum call stack size
  const remaining = [value]
  while (remaining.length > 0) {
    const current: any = remaining.pop()
    if (seen.has(current) || !isPlainObjectOrArray(current)) continue
    seen.add(current)

    for (const key of Object.keys(current)) {
      if (isPrototypePollutionKey(key, current[key])) {
        Reflect.deleteProperty(current, key)
      } else if (typeof current[key] === 'object' && current[key] !== null) {
        remaining.push(current[key])
      }
    }
  }
}

function isPlainObjectOrArray(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false
  if (Array.isArray(value)) return true
  const prototype = Object.getPrototypeOf(value)
  return prototype === null || Object.getPrototypeOf(prototype) === null
}
