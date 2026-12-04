import {
  EVIDENCE_TYPES, MAX_EVIDENCE_BYTES, evidenceSignatureMatches,
  isConfirmationToken, isDisputeCategory, isDisputeDescription,
  isOrderReference, isSellerDisputeResponse,
} from "./validation.ts";

Deno.test("accepts and normalizes valid order references", () => {
  if (!isOrderReference("ob-0123456789abcdefabcd")) throw new Error("Valid reference rejected");
  if (isOrderReference("OB-123")) throw new Error("Short reference accepted");
  if (isOrderReference("OB-0123456789abcdefabcg")) throw new Error("Invalid character accepted");
});

Deno.test("requires a 64-character hexadecimal private token", () => {
  if (!isConfirmationToken("a".repeat(64))) throw new Error("Valid token rejected");
  if (isConfirmationToken("a".repeat(63))) throw new Error("Short token accepted");
  if (isConfirmationToken("g".repeat(64))) throw new Error("Non-hex token accepted");
});

Deno.test("validates dispute categories and descriptions", () => {
  if (!isDisputeCategory("damaged_item") || !isDisputeCategory("other")) throw new Error("Valid category rejected");
  if (isDisputeCategory("admin_override")) throw new Error("Unknown category accepted");
  if (!isDisputeDescription("The item arrived damaged.")) throw new Error("Valid description rejected");
  if (isDisputeDescription("too short")) throw new Error("Short description accepted");
  if (isDisputeDescription("x".repeat(5001))) throw new Error("Oversized description accepted");
});

Deno.test("validates seller response length boundaries", () => {
  if (!isSellerDisputeResponse("OK.")) throw new Error("Minimum valid response rejected");
  if (isSellerDisputeResponse("no")) throw new Error("Short response accepted");
  if (isSellerDisputeResponse("x".repeat(5001))) throw new Error("Oversized response accepted");
});

Deno.test("accepts only supported evidence file signatures", () => {
  const cases: [string, number[], boolean][] = [
    ["image/jpeg", [0xff,0xd8,0xff,0x00], true],
    ["image/png", [137,80,78,71,13,10,26,10], true],
    ["image/webp", [82,73,70,70,0,0,0,0,87,69,66,80], true],
    ["application/pdf", [37,80,68,70,45], true],
    ["video/mp4", [0,0,0,24,102,116,121,112,105,115,111,109], true],
    ["image/png", [0,1,2,3,4,5,6,7], false],
    ["image/gif", [71,73,70,56,57,97], false],
    ["image/jpeg", [0xff,0xd8], false],
  ];
  for (const [type, values, expected] of cases) {
    if (evidenceSignatureMatches(type, new Uint8Array(values)) !== expected) throw new Error("Unexpected signature result for " + type);
  }
});

Deno.test("evidence policy is capped at 10 MiB and known formats", () => {
  if (MAX_EVIDENCE_BYTES !== 10 * 1024 * 1024) throw new Error("Unexpected upload limit");
  if (EVIDENCE_TYPES["image/png"] !== "png" || EVIDENCE_TYPES["application/pdf"] !== "pdf") throw new Error("Expected formats missing");
  if (EVIDENCE_TYPES["image/svg+xml"]) throw new Error("Active SVG content must not be accepted");
});
