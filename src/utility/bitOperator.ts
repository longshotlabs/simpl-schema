/**
 * The bitwise operations supported by the $bit update operator, for example
 * `{ $bit: { flags: { or: 4 } } }`
 *
 * See https://www.mongodb.com/docs/manual/reference/operator/update/bit/
 */
export const bitOperations: ReadonlySet<string> = new Set(['and', 'or', 'xor'])
