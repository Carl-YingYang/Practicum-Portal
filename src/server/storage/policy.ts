export function boundedMb(name: string, fallback: number, max = 102400) {
  const mb = Number(process.env[name] ?? fallback);
  return (
    (Number.isFinite(mb) && mb >= 1 && mb <= max ? mb : fallback) * 1024 * 1024
  );
}
export function studentUploadPolicy() {
  return {
    // Evidence uploads are enabled for permitted report sections. The byte
    // budget and image count stay bounded; environment flags cannot raise
    // the image cap beyond 24.
    imagesEnabled: true,
    limitBytes: boundedMb("PORTAL_STUDENT_UPLOAD_MB", 3),
    maxImages: 24,
  };
}
