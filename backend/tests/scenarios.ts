import { secret, type fixture } from "./fixture";
export type Scenario = Awaited<ReturnType<typeof fixture>>;
export const due = () => new Date(Date.now() + 86400000).toISOString();
export const location = {
  name: "River House",
  address: "25 Fictional Crescent",
  contactPerson: "Casey",
  contact: "info@example.org",
  city: "Northport",
  active: true,
};
export const center = {
  ...location,
  hours: "09:00–18:00",
  postalCode: "001234",
};
export const blankets = { category: "Blankets", quantity: 20 };
export const donation = () => ({
  donor: "Sam Winter",
  area: "Westside",
  city: "Northport",
  contact: "sam@example.org",
  address: "4 North Example Road",
  pickupAt: due(),
  items: [blankets],
});
export async function user(
  f: Scenario,
  role: "Volunteer" | "Shelter" | "Coordinator",
  name: string,
  shelterId?: string,
) {
  const password = secret(),
    email = name + "@example.org";
  const info = { name, email, role, shelterId };
  if (role === "Coordinator") {
    const { Tx } = await import("../src/repositories/store");
    const { addUser } = await import("../src/auth/password");
    const tx = new Tx();
    await addUser(tx, info, password);
    await tx.commit();
  } else await f.admin("users", { ...info, password });
  const call = f.agent();
  const { id } = await call("auth/login", { email, password });
  return { call, id, email, password };
}
export const profile = { name: "Morgan", phone: "+12025550123", city: "North" };
export const org = {
  ...profile,
  description: "Winter clothing distribution",
  email: "relief@example.org",
  areas: "Central",
  categories: ["Blankets", "Gloves"],
  pickup: true,
  general: true,
  version: 0,
};
