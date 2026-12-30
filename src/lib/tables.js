// Table count rules, the same as the backend's (emenu-backend config/constants.js getTableCount).
// FREE always has 8 tables; a PRO owner sets their own number, from 8 up to the plan's tableLimit.
// Checked in the browser first so mistakes show before saving; the backend still checks everything.

export const MIN_TABLE_COUNT = 8;

/** Returns an error message, or null when the count can be saved. */
export function validateTableCount(value, tableLimit) {
  const text = String(value).trim();
  const count = Number(text);
  if (!/^\d+$/.test(text) || count < MIN_TABLE_COUNT || count > tableLimit) {
    return `Number of tables must be a whole number from ${MIN_TABLE_COUNT} to ${tableLimit}.`;
  }
  return null;
}
