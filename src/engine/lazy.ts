/** A thing that is made when it is first asked for. */
export interface Lazy<T> {
  (): T;
  isMade(): boolean;
}

export const lazy = <T>(make: () => T): Lazy<T> => {
  let made: { readonly it: T } | null = null;
  const get = () => {
    made ??= { it: make() };
    return made.it;
  };
  return Object.assign(get, { isMade: () => made !== null });
};
