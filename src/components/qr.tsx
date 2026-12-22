import QRCode from "qrcode";

const PARTS = 14;

/** A QR code as SVG, split into diagonal parts so that it can appear corner to corner. */
export function Qr({ value, label }: { value: string; label: string }) {
  const { size, data } = QRCode.create(value, { errorCorrectionLevel: "M" }).modules;
  const parts = Array.from({ length: PARTS }, () => "");
  data.forEach((dark, i) => {
    if (!dark) return;
    const x = i % size;
    const y = Math.floor(i / size);
    parts[Math.floor(((x + y) / (2 * size - 1)) * PARTS)] += `M${x} ${y}h1v1h-1z`;
  });
  return (
    // Scanners need a clear margin of four modules around the code.
    <svg viewBox={`-4 -4 ${size + 8} ${size + 8}`} role="img" aria-label={label} shapeRendering="crispEdges" className="w-full bg-white">
      {parts.map((path, i) => (
        <path key={i} d={path} className="qr-part" style={{ "--i": i } as React.CSSProperties} />
      ))}
    </svg>
  );
}
