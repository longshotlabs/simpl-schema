/**
 * The update operators that calculate the new value of a field from its current value. We don't
 * know the result, so their operands aren't compared with `min`, `max`, or `allowedValues`.
 */
export const calculatingOperators: ReadonlySet<string | null> = new Set(['$bit', '$inc', '$mul'])
