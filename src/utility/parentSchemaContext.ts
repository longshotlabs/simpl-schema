import { FieldInfo, ParentSchemaContext } from '../types.js'

/**
 * Creates the `this.parentSchema` object for functions in a schema definition
 *
 * @param getFieldInfo Gets info for a key that is relative to the outermost schema
 * @param subschemaKeys The specific keys of all fields, from the outermost to the innermost, that
 *   have a subschema that contains the current field. For example, `['a', 'a.b.0']`.
 * @param outermostParent The parent of the outermost schema, if it is also a subschema
 * @returns Context for the schema that has the innermost subschema, or `null` if there isn't one
 */
export function createParentSchemaContext(
  getFieldInfo: <ValueType>(key: string) => FieldInfo<ValueType>,
  subschemaKeys: string[],
  outermostParent: ParentSchemaContext | null = null
): ParentSchemaContext | null {
  let context = outermostParent
  let prefix = ''
  for (const subschemaKey of subschemaKeys) {
    const schemaPrefix = prefix
    context = {
      field: (fieldName) => getFieldInfo(schemaPrefix + fieldName),
      key: subschemaKey.slice(schemaPrefix.length),
      parentSchema: context
    }
    prefix = `${subschemaKey}.`
  }
  return context
}
