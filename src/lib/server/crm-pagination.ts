// Supabase/PostgREST limits the number of rows returned by a single request.
// Keep all pages scoped by the caller, and use a stable unique sort on every
// query. A failed page must abort the entire read, not look like missing data.
const PAGE_SIZE = 500;

export async function readAllCrmPages<T, E extends { message: string }>(
  load: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: E | null }>,
): Promise<{ data: T[] | null; error: E | null }> {
  const rows: T[] = [];
  for (let offset = 0; ;) {
    const { data, error } = await load(offset, offset + PAGE_SIZE - 1);
    if (error) return { data: null, error };
    if (!data?.length) return { data: rows, error: null };
    rows.push(...data);
    offset += data.length;
  }
}
