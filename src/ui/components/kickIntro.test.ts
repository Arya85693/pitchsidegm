import { describe, expect, it } from "vitest";
import volley from "../assets/kick-volley.json";
import { recolour } from "./KickIntro";

type Paint = { ty: string; c: { k: number[] } };
const paints = (o: unknown, out: Paint[] = []): Paint[] => {
  if (Array.isArray(o)) o.forEach((x) => paints(x, out));
  else if (o && typeof o === "object") {
    const r = o as Record<string, unknown>;
    if ((r.ty === "fl" || r.ty === "st") && Array.isArray((r.c as { k?: unknown })?.k)) out.push(r as unknown as Paint);
    Object.values(r).forEach((x) => paints(x, out));
  }
  return out;
};
const hex = (k: number[]) => `#${k.slice(0, 3).map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("")}`;

describe("kick intro", () => {
  it("swaps the kit colours and leaves the rest", () => {
    const out = recolour(volley, { "#d9022e": "#123456" });
    const before = paints(volley).map((p) => hex(p.c.k));
    const after = paints(out).map((p) => hex(p.c.k));
    expect(before).toContain("#d9022e");
    expect(after).not.toContain("#d9022e");
    expect(after).toContain("#123456");
    before.forEach((c, i) => { if (c !== "#d9022e") expect(after[i]).toBe(c); });
  });

  it("does not change the original", () => {
    const first = JSON.stringify(volley);
    recolour(volley, { "#d9022e": "#000000" });
    expect(JSON.stringify(volley)).toBe(first);
  });
});
