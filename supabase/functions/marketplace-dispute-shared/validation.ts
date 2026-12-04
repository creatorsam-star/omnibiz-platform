export const DISPUTE_CATEGORIES = [
  "not_received", "wrong_item", "damaged_item", "missing_items",
  "seller_non_delivery", "buyer_misconduct", "payment_issue", "other",
] as const;

export const EVIDENCE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
  "video/mp4": "mp4",
};

export const MAX_EVIDENCE_BYTES = 10 * 1024 * 1024;

export function isOrderReference(value: string): boolean {
  return /^OB-[A-F0-9]{20}$/.test(value.trim().toUpperCase());
}

export function isConfirmationToken(value: string): boolean {
  return /^[a-f0-9]{64}$/i.test(value.trim());
}

export function isDisputeCategory(value: string): boolean {
  return (DISPUTE_CATEGORIES as readonly string[]).includes(value);
}

export function isDisputeDescription(value: string): boolean {
  const length = value.trim().length;
  return length >= 10 && length <= 5000;
}

export function isSellerDisputeResponse(value: string): boolean {
  const length = value.trim().length;
  return length >= 3 && length <= 5000;
}

export function evidenceSignatureMatches(type: string, bytes: Uint8Array): boolean {
  if (type === "image/jpeg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (type === "image/png") return bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((v,i) => bytes[i] === v);
  if (type === "image/webp") return bytes.length >= 12 && String.fromCharCode(...bytes.slice(0,4)) === "RIFF" && String.fromCharCode(...bytes.slice(8,12)) === "WEBP";
  if (type === "application/pdf") return bytes.length >= 5 && String.fromCharCode(...bytes.slice(0,5)) === "%PDF-";
  if (type === "video/mp4") return bytes.length >= 12 && String.fromCharCode(...bytes.slice(4,8)) === "ftyp";
  return false;
}
