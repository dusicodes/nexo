import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDatabase } from "@/test/test-database";

type SettingsModule = typeof import("./settings");

describe("Settings", () => {
  let settings: SettingsModule;

  useTestDatabase();

  beforeAll(async () => {
    settings = await import("./settings");
  });

  beforeEach(async () => {
    const { getDb } = await import("@/db/client");
    const schema = await import("@/db/schema");
    await getDb().delete(schema.settings);
  });

  it("starts with weeks on Monday and no light or dark chosen", async () => {
    expect(await settings.read()).toEqual({ theme: null, weekStart: "monday" });
  });

  it("keeps each change, and the latest one wins", async () => {
    await settings.change({ name: "theme", value: "light" });
    await settings.change({ name: "weekStart", value: "sunday" });
    await settings.change({ name: "theme", value: "dark" });
    expect(await settings.read()).toEqual({ theme: "dark", weekStart: "sunday" });
  });

  it("refuses a value a Setting does not have, and keeps the old one", async () => {
    await settings.change({ name: "weekStart", value: "sunday" });
    await expect(
      settings.change({ name: "weekStart", value: "tuesday" } as never),
    ).rejects.toBeInstanceOf(settings.InvalidSettingError);
    await expect(settings.change({ name: "colour", value: "dark" } as never)).rejects.toBeInstanceOf(
      settings.InvalidSettingError,
    );
    expect((await settings.read()).weekStart).toBe("sunday");
  });

  it("leaves the Calendar's own choices in the store alone", async () => {
    const { getDb } = await import("@/db/client");
    const schema = await import("@/db/schema");
    await getDb().insert(schema.settings).values({ key: "calendar.nexo.shown", value: false });
    await settings.change({ name: "weekStart", value: "sunday" });
    const rows = await getDb().select().from(schema.settings);
    expect(rows.find((row) => row.key === "calendar.nexo.shown")?.value).toBe(false);
  });
});
