import { describe, expect, it } from "vitest";
import { newGame, playUntil } from "../engine/season";
import { fakeSimulator, syntheticSnapshot } from "../engine/testing/synthetic";
import { addDays } from "../engine/calendar";
import { memoryBackend, type CloudSaveRow } from "./backend";
import { compareCopies, downloadWorld, uploadWorld } from "./sync";

describe("cloud saves", () => {
  it("a save started on one device continues on another", async () => {
    const cloudData = new Map<string, { row: CloudSaveRow; file: Blob }>();
    const laptop = memoryBackend(cloudData);
    const phone = memoryBackend(cloudData);

    // Laptop: start a save, play a month, upload.
    const snap = syntheticSnapshot(2, 6, 3);
    const world = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 11 });
    const target = addDays(world.meta.date, 30);
    playUntil(world, fakeSimulator, (w) => w.meta.date >= target, 40);
    await expect(uploadWorld(laptop, world)).rejects.toThrow("Not signed in");
    await laptop.signIn("me@example.com");
    const row = await uploadWorld(laptop, world);
    expect(row.gameDate).toBe(world.meta.date);
    expect(row.sizeBytes).toBeGreaterThan(0);

    // Phone: sign in, find the save, download it: the very same world.
    await phone.signIn("me@example.com");
    const [listed] = await phone.list();
    expect(listed.saveId).toBe(world.meta.id);
    expect(compareCopies(null, listed)).toBe("only-cloud");
    const onPhone = await downloadWorld(phone, listed.saveId);
    expect(onPhone).toEqual(JSON.parse(JSON.stringify(world)));

    // Phone plays on (the save carries its own seed, so play is deterministic) and uploads.
    const later = addDays(onPhone.meta.date, 14);
    playUntil(onPhone, fakeSimulator, (w) => w.meta.date >= later, 40);
    await uploadWorld(phone, onPhone);

    // Back on the laptop, the cloud copy is ahead; after downloading, they match.
    const [fresh] = await laptop.list();
    expect(compareCopies(world.meta, fresh)).toBe("cloud-ahead");
    expect(compareCopies(onPhone.meta, fresh)).toBe("same");
    const back = await downloadWorld(laptop, fresh.saveId);
    expect(back.meta.date).toBe(onPhone.meta.date);
    expect(back.fixtures.filter((f) => f.result).length).toBe(onPhone.fixtures.filter((f) => f.result).length);

    await laptop.remove(world.meta.id);
    expect(await phone.list()).toHaveLength(0);
  });

  it("rejects a file that isn't a save", async () => {
    const cloud = memoryBackend();
    await cloud.signIn("me@example.com");
    const junk = new Blob([new Uint8Array([1, 2, 3])]);
    await cloud.upload({ saveId: "x", name: "x", clubId: "c", clubName: "c", season: "s", gameDate: "2026-01-01", startMode: "live", sizeBytes: 3, updatedAt: "" }, junk);
    await expect(downloadWorld(cloud, "x")).rejects.toThrow();
  });

  it("compares copies by in-game date", () => {
    expect(compareCopies({ date: "2027-03-01" }, { gameDate: "2027-01-01" })).toBe("here-ahead");
    expect(compareCopies({ date: "2027-03-01" }, null)).toBe("only-here");
  });
});
