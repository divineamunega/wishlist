import { expect, it } from "vitest";

// Deliberately failing, to prove a failing test stops the deploy. Will be reverted.
it("fails on purpose", () => {
  expect(1 + 1).toBe(3);
});
