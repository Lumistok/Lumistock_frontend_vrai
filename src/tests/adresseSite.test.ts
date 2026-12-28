import { describe, expect, it } from "vitest";
import { adresseSite } from "../configServer";

describe("adresse du site public", () => {
  it("mène au vrai site dans une version publiée sans réglage", () => {
    expect(adresseSite(undefined, false)).toBe("https://lumistok.com");
    expect(adresseSite("", false)).toBe("https://lumistok.com");
  });
  it("reste locale en développement et respecte le réglage", () => {
    expect(adresseSite(undefined, true)).toBe("http://localhost:5180");
    expect(adresseSite("https://exemple.test/", false)).toBe("https://exemple.test");
  });
});
