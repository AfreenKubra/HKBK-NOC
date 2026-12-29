import QRCode from "qrcode";

/** A QR code as SVG. */
export function Qr({ value, label }: { value: string; label: string }) {
  const { size, data } = QRCode.create(value, { errorCorrectionLevel: "M" }).modules;
  let path = "";
  data.forEach((dark, i) => {
    if (dark) path += `M${i % size} ${Math.floor(i / size)}h1v1h-1z`;
  });
  return (
    // Scanners need a clear margin of four modules around the code.
    <svg viewBox={`-4 -4 ${size + 8} ${size + 8}`} role="img" aria-label={label} shapeRendering="crispEdges" className="w-full bg-white">
      <path d={path} />
    </svg>
  );
}
