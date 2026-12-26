type Store = { subscribe: (listener: () => void) => unknown };

/**
 * One store for each person, as long as the app is open. Whoever comes back through the login still has what was
 * waiting then, and whoever else signs in has nothing to do with it. While one of them holds something unsaved,
 * the browser asks before it closes the page, also at the login or while somebody else is signed in.
 */
export function storesByPerson<S extends Store>(create: (personId: string) => S, hasUnsaved: (store: S) => boolean): (personId: string) => S {
  const stores = new Map<string, S>();
  const warn = (event: Event) => event.preventDefault();
  const warnIfUnsaved = () => {
    if ([...stores.values()].some(hasUnsaved)) addEventListener("beforeunload", warn);
    else removeEventListener("beforeunload", warn);
  };
  return (personId) => {
    const known = stores.get(personId);
    if (known) return known;
    const store = create(personId);
    // A server has many people, and draws each page anew.
    if (typeof window !== "undefined") {
      stores.set(personId, store);
      store.subscribe(warnIfUnsaved);
    }
    return store;
  };
}
