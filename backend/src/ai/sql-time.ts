// Sequelize's raw replacement interpolation does not apply the connection's
// timezone to Date values. Our DATETIME columns store UTC, so bind UTC text.
export function utcReplacements<T extends Record<string, unknown>>(values: T): Record<string, unknown> {
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [
    key, value instanceof Date ? value.toISOString().slice(0, 23).replace('T', ' ') : value,
  ]));
}
