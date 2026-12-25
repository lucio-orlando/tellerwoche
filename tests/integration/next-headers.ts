// Stands in for next/headers. It must not import app code, which imports next/headers itself.
export type Cookie = { name: string; value: string; maxAge?: number };
type ActiveRequest = { headers: Headers; jar: Map<string, string>; store(cookies: Cookie[]): void };

let active: ActiveRequest;

export function setActiveRequest(request: ActiveRequest) {
  active = request;
}

export const headers = async () => active.headers;

export async function cookies() {
  const { jar, store } = active;
  return {
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (cookie: Cookie) => store([cookie]),
  };
}
