import { assertEquals } from "jsr:@std/assert@1";
import { escapeIlikePattern } from "./helpers.ts";

Deno.test("escapes ILIKE wildcard characters in email addresses", () => {
  assertEquals(
    escapeIlikePattern("a_b%c\\d@example.com"),
    "a\\_b\\%c\\\\d@example.com",
  );
});

Deno.test("leaves ordinary email addresses unchanged", () => {
  assertEquals(
    escapeIlikePattern("customer@example.com"),
    "customer@example.com",
  );
});
