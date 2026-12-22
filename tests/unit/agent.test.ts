import { describe, expect, it } from "vitest";
import { redact } from "@/lib/agent/redact";
import { createTools } from "@/lib/agent/tools";
import type { Approval, NocRequest } from "@/lib/types";

describe("redact", () => {
  it("removes USNs, emails, phone numbers and names", () => {
    const text = "Asha (1hk22ai001, asha@hkbk.edu.in, 98450 12345) must see Dr. Rao";
    expect(redact(text, ["Asha Khan", "Dr. Rao"])).toBe("[name] ([USN], [email] [phone]) must see Dr. [name]");
  });
  it("leaves ordinary words that contain a name alone", () => {
    expect(redact("Submit the manual and raovali form", ["Manu Rao"])).toBe("Submit the manual and raovali form");
  });
  it("copes with names that contain regex characters", () => {
    expect(redact("ask (Ali*)", ["(Ali*)"])).toBe("ask [name]");
  });
});

describe("tools", () => {
  const request = {
    id: "r1", status: "on_hold", student_name: "Asha Khan", usn: "1HK22AI001", attendance_pct: 82, attendance_threshold: 75,
    condonation_floor: 65, fees_cleared: true, condonation_doc_path: null,
  } as NocRequest;
  const approvals = [
    { stage: "subject", subject_code: "AI501", approver_name: "Dr Rao", approver_email: "rao@hkbk.edu.in", decision: "hold", reason: "Asha 1HK22AI001: submit the lab record to Rao" },
    { stage: "subject", subject_code: "AI502", approver_name: "Dr Sen", approver_email: "sen@hkbk.edu.in", decision: "pending" },
    { stage: "class", approver_email: "class@hkbk.edu.in", decision: "pending" },
  ] as Approval[];

  it("never exposes a name, USN or email", () => {
    const tools = createTools({ request, approvals, window: null, names: ["Asha Khan", "Dr Rao", "Dr Sen"] });
    const output = JSON.stringify(Object.values(tools).map((tool) => tool()));
    expect(output).toContain("submit the lab record");
    for (const secret of ["Asha", "Khan", "1HK22AI001", "Rao", "Sen", "@"]) expect(output).not.toContain(secret);
  });
  it("names the stage and subject that are waiting", () => {
    const tools = createTools({ request, approvals, window: null, names: [] });
    expect(tools.get_my_noc_status()).toMatchObject({ waiting_on: "subject teacher", subjects_waiting: ["AI502"] });
  });
});
