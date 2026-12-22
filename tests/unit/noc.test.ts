import { beforeAll, describe, expect, it } from "vitest";
import { sniffDocument } from "@/lib/documents";
import { istInputToDate, toIstInput } from "@/lib/format";
import { renderNoc } from "@/lib/pdf";
import { isValidSignature, verifyUrl } from "@/lib/signature";
import type { Approval, NocRequest } from "@/lib/types";
import { isCollegeEmail } from "@/lib/usn";

beforeAll(() => {
  process.env.NOC_SIGNING_SECRET = "unit-test-secret";
  process.env.APP_URL = "https://noc.example/";
});

describe("QR signature", () => {
  it("accepts its own and refuses anything altered", () => {
    const url = new URL(verifyUrl("id-1", "NOC-2026-00001"));
    expect(url.origin + url.pathname).toBe("https://noc.example/verify");
    const sig = url.searchParams.get("sig")!;
    expect(isValidSignature("id-1", "NOC-2026-00001", sig)).toBe(true);
    expect(isValidSignature("id-2", "NOC-2026-00001", sig)).toBe(false);
    expect(isValidSignature("id-1", "NOC-2026-00002", sig)).toBe(false);
    expect(isValidSignature("id-1", "NOC-2026-00001", sig.slice(1))).toBe(false);
    expect(isValidSignature("id-1", "NOC-2026-00001", "")).toBe(false);
  });
});

it("renders a NOC even with a non-Latin name and many subjects", async () => {
  const request = {
    id: "id-1", noc_number: "NOC-2026-00001", issued_at: "2026-12-22T05:00:00Z", student_name: "ಆಶಾ Asha", usn: "1HK22AI001",
    department: "AIML", semester: 5, section_name: "A", attendance_pct: 71.5,
  } as NocRequest & { noc_number: string; issued_at: string };
  const approvals = Array.from({ length: 40 }, (_, i) => ({
    id: String(i), stage: "subject", subject_code: `AI5${i}`, subject_name: "A very long subject name ".repeat(5),
    approver_name: "Dr Rao", approver_email: "rao@hkbk.edu.in", decided_at: "2026-12-22T05:00:00Z",
  })) as Approval[];
  const bytes = await renderNoc(request, approvals, "Dec 2026");
  expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
});

it("reads and writes window times as Indian time", () => {
  expect(istInputToDate("2026-12-22T09:00")?.toISOString()).toBe("2026-12-22T03:30:00.000Z");
  expect(toIstInput("2026-12-22T03:30:00Z")).toBe("2026-12-22T09:00");
  expect(istInputToDate("tomorrow")).toBeNull();
});

it("accepts college addresses only", () => {
  expect(isCollegeEmail(" Asha@HKBK.edu.in ")).toBe(true);
  for (const bad of ["a@gmail.com", "a@hkbk.edu.in.evil.com", "a@evil.com@hkbk.edu.in", "@hkbk.edu.in", "a@xhkbk.edu.in"]) {
    expect(isCollegeEmail(bad)).toBe(false);
  }
});

it("recognises documents by content, not name", () => {
  expect(sniffDocument(Buffer.from("%PDF-1.7"))?.extension).toBe("pdf");
  expect(sniffDocument(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))?.extension).toBe("jpg");
  expect(sniffDocument(Buffer.from("<html>"))).toBeNull();
});
