import { describe, it, expect } from "vitest";
import { isEmailRateLimit, inviteErrorMessage, SMTP_RATE_LIMIT_MESSAGE } from "@/lib/inviteError";

// Phase 6 finding #2: the Supabase email-send rate limit must be surfaced as an
// actionable message (configure custom SMTP), not the raw "email rate limit
// exceeded". Detection must match the specific error, not everything.
describe("isEmailRateLimit", () => {
  it("detects the rate limit by 429 status", () => {
    expect(isEmailRateLimit({ status: 429, message: "whatever" })).toBe(true);
  });
  it("detects it by message text", () => {
    expect(isEmailRateLimit({ message: "email rate limit exceeded" })).toBe(true);
  });
  it("detects it by error code", () => {
    expect(isEmailRateLimit({ code: "over_email_send_rate_limit" })).toBe(true);
  });
  it("does NOT match unrelated errors", () => {
    expect(isEmailRateLimit({ status: 400, message: "Email address is invalid" })).toBe(false);
    expect(isEmailRateLimit(null)).toBe(false);
    expect(isEmailRateLimit(undefined)).toBe(false);
  });
});

describe("inviteErrorMessage", () => {
  it("returns the actionable SMTP guidance for a rate-limit error", () => {
    const msg = inviteErrorMessage({ status: 429, message: "email rate limit exceeded" });
    expect(msg).toBe(SMTP_RATE_LIMIT_MESSAGE);
    expect(msg).toMatch(/custom SMTP provider/i);
  });
  it("passes other invite errors through their own message", () => {
    expect(inviteErrorMessage({ status: 400, message: "Email address is invalid" })).toBe(
      "Email address is invalid",
    );
  });
  it("falls back to a generic message when there is none", () => {
    expect(inviteErrorMessage({})).toBe("invite failed");
  });
});
