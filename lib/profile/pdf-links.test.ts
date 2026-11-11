import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { findPdfLinks } from "@/lib/profile/pdf-links";

describe("findPdfLinks", () => {
  it("reads link annotations written as plain PDF objects", () => {
    const pdf = Buffer.from(
      "%PDF-1.4\n5 0 obj\n<</Type/Annot/Subtype/Link/A<</S/URI/URI(https://www.linkedin.com/in/ada)>>>>\nendobj\n",
      "latin1",
    );

    expect(findPdfLinks(pdf)).toEqual(["https://www.linkedin.com/in/ada"]);
  });

  it("unescapes brackets inside the link", () => {
    const pdf = Buffer.from("<</URI(https://example.com/a\\(b\\))>>", "latin1");

    expect(findPdfLinks(pdf)).toEqual(["https://example.com/a(b)"]);
  });

  it("reads links from compressed object streams", () => {
    const body = deflateSync(Buffer.from("<</S/URI/URI(https://linkedin.com/in/ada)>>", "latin1"));
    const pdf = Buffer.concat([
      Buffer.from("%PDF-1.5\n7 0 obj\n<</Type/ObjStm/Filter/FlateDecode>>\nstream\n", "latin1"),
      body,
      Buffer.from("\nendstream\nendobj\n", "latin1"),
    ]);

    expect(findPdfLinks(pdf)).toEqual(["https://linkedin.com/in/ada"]);
  });

  it("returns nothing for a PDF without links", () => {
    expect(findPdfLinks(Buffer.from("%PDF-1.4\nstream\nnot compressed\nendstream\n", "latin1"))).toEqual([]);
  });
});
