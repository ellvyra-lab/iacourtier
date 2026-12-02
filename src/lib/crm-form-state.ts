// Refresh saved fields while retaining intentional, unsaved edits in a form.
export function mergeSavedFields<T extends Record<string, string>>(draft: T, previous: T, incoming: T): T {
  return Object.fromEntries(Object.keys(incoming).map(key => [key, draft[key] === previous[key] ? incoming[key] : draft[key]])) as T;
}
