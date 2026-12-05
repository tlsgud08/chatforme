export function catalogCopyName(base: string, names: ReadonlySet<string>, maxLength = Infinity): string {
  let name = base;
  for (let number = 2; names.has(name); number += 1) {
    const suffix = ` ${number}`;
    name = base.slice(0, maxLength - suffix.length) + suffix;
  }
  return name;
}
