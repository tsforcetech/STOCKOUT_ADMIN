import { describe, expect, it } from "vitest";
import { accountEmailIssue } from "../template-rules";

describe("account email templates (sign-up code etc.)", () => {
  const full = { subject: "Your code", bodyHtml: "<p>{{code}}</p>", bodyText: "{{code}}", parameters: [{ name: "code" }] };
  it("a complete version is fine; other templates are not affected", () => {
    expect(accountEmailIssue("AUTH_EMAIL_VERIFICATION_CODE", "EMAIL", full)).toBeNull();
    expect(accountEmailIssue("ORDER_PLACED", "EMAIL", { ...full, bodyText: "" })).toBeNull();
    expect(accountEmailIssue("AUTH_EMAIL_VERIFICATION_CODE", "PUSH", { ...full, bodyText: "" })).toBeNull();
  });
  it("a missing text body or parameter list is named, so it can't be activated", () => {
    expect(accountEmailIssue("auth_email_verification_code", "EMAIL", { ...full, bodyText: " ", parameters: [] })).toMatch(/text body, at least one parameter/);
  });
});
