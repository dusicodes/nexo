import { beforeAll, describe, expect, it } from "vitest";
import { useTestDatabase } from "@/test/test-database";

describe("the Vim motions switch", () => {
  let vim: typeof import("./vim-switch");

  useTestDatabase();

  beforeAll(async () => {
    vim = await import("./vim-switch");
  });

  it("is on until the owner switches it off", async () => {
    expect(await vim.isOn()).toBe(true);
    await vim.switchTo(false);
    expect(await vim.isOn()).toBe(false);
    await vim.switchTo(true);
    expect(await vim.isOn()).toBe(true);
  });
});
