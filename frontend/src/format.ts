import { label, type Item } from "../../shared/model";
export const date = (d: string | number) =>
  new Date(d).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
export const words = (s: string) => s.toLowerCase().replaceAll("_", " ");
export const item = (i: Item) => i.quantity + " × " + label(i);
export const localTime = (value: string) => {
  const d = new Date(value);
  return new Date(+d - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
};
