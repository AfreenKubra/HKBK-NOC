import "server-only";
import { PDFDocument, rgb, StandardFonts, type PDFFont } from "pdf-lib";
import QRCode from "qrcode";
import { formatDate } from "./format";
import { verifyUrl } from "./signature";
import { STAGE_LABEL, type Approval, type NocRequest } from "./types";
import { decidedBy, isCondonation } from "./workflow";

const INK = rgb(0.11, 0.14, 0.19);
const MUTED = rgb(0.38, 0.42, 0.48);
const RULE = rgb(0.78, 0.8, 0.83);

/** The built-in PDF fonts only cover Latin text, and throw on anything else. */
function printable(font: PDFFont, value: string): string {
  return [...value]
    .map((char) => {
      try {
        font.encodeText(char);
        return char;
      } catch {
        return "?";
      }
    })
    .join("");
}

function fit(font: PDFFont, value: string, size: number, width: number): string {
  let text = printable(font, value);
  if (font.widthOfTextAtSize(text, size) <= width) return text;
  while (text && font.widthOfTextAtSize(`${text}...`, size) > width) text = text.slice(0, -1);
  return `${text}...`;
}

export async function renderNoc(
  request: NocRequest & { noc_number: string; issued_at: string },
  approvals: Approval[],
  windowName: string,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${request.noc_number} ${request.usn}`);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const [width, height] = [595.28, 841.89];
  const margin = 56;
  const right = width - margin;
  let page = pdf.addPage([width, height]);
  let y = height - 72;

  const write = (value: string, x: number, options: { font?: PDFFont; size?: number; color?: typeof INK; width?: number } = {}) => {
    const { font = regular, size = 10, color = INK, width: max = right - x } = options;
    page.drawText(fit(font, value, size, max), { x, y, size, font, color });
  };
  const rule = (at: number) =>
    page.drawLine({ start: { x: margin, y: at }, end: { x: right, y: at }, thickness: 0.75, color: RULE });

  write("HKBK College of Engineering", margin, { font: bold, size: 16 });
  y -= 18;
  write(`Department of ${request.department}`, margin, { color: MUTED });
  y -= 40;
  write("No Objection Certificate", margin, { font: bold, size: 22 });
  y -= 20;
  write("for issue of the examination hall ticket", margin, { color: MUTED });

  const qr = await pdf.embedPng(
    await QRCode.toBuffer(verifyUrl(request.id, request.noc_number), { errorCorrectionLevel: "M", margin: 0, width: 480 }),
  );
  const qrSize = 116;
  page.drawImage(qr, { x: right - qrSize, y: height - 72 - qrSize + 12, width: qrSize, height: qrSize });

  y -= 34;
  const condoned = approvals.some((a) => isCondonation(a.stage));
  const details: [string, string][] = [
    ["NOC number", request.noc_number],
    ["Student", request.student_name],
    ["USN", request.usn],
    ["Section", `${request.department}, semester ${request.semester}, section ${request.section_name}`],
    ["Examination", windowName],
    ["Attendance", `${request.attendance_pct}%${condoned ? " (shortage condoned by the HOD)" : ""}`],
    ["Fee dues", "Cleared"],
    ["Issued on", formatDate(request.issued_at)],
  ];
  for (const [label, value] of details) {
    write(label, margin, { color: MUTED });
    write(value, margin + 110, { font: bold });
    y -= 19;
  }

  y -= 18;
  write("Approvals", margin, { font: bold, size: 12 });
  y -= 10;
  rule(y);
  for (const approval of approvals) {
    if (y < 130) {
      page = pdf.addPage([width, height]);
      y = height - 60;
      rule(y);
    }
    y -= 16;
    const stage = approval.stage === "subject" ? `${approval.subject_code}  ${approval.subject_name}` : STAGE_LABEL[approval.stage];
    write(stage, margin, { size: 9, width: 215 });
    write(decidedBy(approval), margin + 225, { size: 9, width: 175 });
    write(approval.decided_at ? formatDate(approval.decided_at) : "", margin + 410, { size: 9 });
    y -= 8;
    rule(y);
  }

  y -= 28;
  for (const line of [
    "Approved online as shown above. No signature is needed.",
    "Exam section: scan the QR code and check it against the screen, not this page.",
  ]) {
    write(line, margin, { size: 9, color: MUTED });
    y -= 13;
  }
  return pdf.save();
}
