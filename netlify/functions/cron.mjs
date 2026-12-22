import { cronTick } from "../lib/core.mjs";

export const config = { schedule: "*/15 * * * *" };

export default async () => {
  try { await cronTick(); } catch (e) { console.error(e); }
  return new Response("ok");
};
