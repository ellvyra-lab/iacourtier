// Bound middleware Auth verification without accepting an unverified session.
export async function withAuthDeadline<T>(operation: (fetcher: typeof fetch) => Promise<T>, timeoutMs = 6000): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const fetcher: typeof fetch = (input, init) => {
    if (controller.signal.aborted) return Promise.reject(new Error("Authentication verification deadline exceeded"));
    return fetch(input, { ...init, signal: controller.signal });
  };
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("Authentication verification deadline exceeded"));
    }, timeoutMs);
  });
  try { return await Promise.race([Promise.resolve().then(() => operation(fetcher)), deadline]); }
  finally { clearTimeout(timer); controller.abort(); }
}
