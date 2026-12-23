/** An element with these properties and children. */
export function el<K extends keyof HTMLElementTagNameMap>(
  name: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(name), props);
  e.append(...children);
  return e;
}
