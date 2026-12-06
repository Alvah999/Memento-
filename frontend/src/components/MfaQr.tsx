/** Render Supabase TOTP QR whether returned as raw SVG markup or a data-/https URL. */
export function MfaQr({ qr, className }: { qr: string; className?: string }) {
  const value = (qr || "").trim();
  if (!value) return null;
  if (value.startsWith("<")) {
    return <div className={className} dangerouslySetInnerHTML={{ __html: value }} />;
  }
  return <img className={className} src={value} alt="" width={180} height={180} />;
}
