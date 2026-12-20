import { describe, expect, it } from "vitest";
import { parseAuAddress, realestateSearchUrl, streetKey } from "@/lib/listings/address";
import { briefMentionsListing } from "@/lib/listings/brief-mention";
import { domainSearchable, domainSearchBody, pickDomainMatch } from "@/lib/listings/domain-search";

describe("parseAuAddress", () => {
  it("reads a full address with commas", () => {
    expect(parseAuAddress("12 Smith Street, Paddington NSW 2021")).toEqual({
      street: "12 Smith Street",
      unit: null,
      number: "12",
      streetName: "Smith Street",
      suburb: "Paddington",
      state: "NSW",
      postcode: "2021",
      label: "12 Smith Street, Paddington NSW 2021",
    });
  });

  it("reads a unit, and tidies spacing and capitals", () => {
    const a = parseAuAddress("  unit 3, 12a  SMITH ST,  paddington,  nsw  2021 ");
    expect(a).toMatchObject({ unit: "3", number: "12A", streetName: "Smith St", suburb: "Paddington", state: "NSW", postcode: "2021" });
    expect(a?.label).toBe("3/12A Smith St, Paddington NSW 2021");
    expect(parseAuAddress("3/12 Smith St, Paddington NSW 2021")).toMatchObject({ unit: "3", number: "12" });
  });

  it("finds the suburb without commas, even one that starts with St", () => {
    expect(parseAuAddress("12 Smith St Paddington NSW 2021")).toMatchObject({ street: "12 Smith St", suburb: "Paddington", state: "NSW" });
    expect(parseAuAddress("5 Acland St St Kilda VIC 3182")).toMatchObject({ streetName: "Acland St", suburb: "St Kilda", state: "VIC", postcode: "3182" });
  });

  it("reads a state written in full, and drops Australia", () => {
    expect(parseAuAddress("8 Ocean Parade, Burleigh Heads, Queensland 4220, Australia")).toMatchObject({ suburb: "Burleigh Heads", state: "QLD", postcode: "4220" });
  });

  it("keeps what it can of a partial address", () => {
    expect(parseAuAddress("Paddington")).toMatchObject({ street: null, suburb: "Paddington", state: null });
    expect(parseAuAddress("Paddington 2021")).toMatchObject({ suburb: "Paddington", postcode: "2021" });
    expect(parseAuAddress("")).toBeNull();
    expect(parseAuAddress(null)).toBeNull();
  });
});

describe("streetKey", () => {
  it("treats a street type and its short form as the same", () => {
    expect(streetKey("Smith Street")).toBe("smith st");
    expect(streetKey("SMITH ST")).toBe("smith st");
    expect(streetKey("Ocean Parade")).toBe(streetKey("Ocean Pde"));
    expect(streetKey("Street")).toBe("street");
  });
});

describe("realestateSearchUrl", () => {
  it("searches the suburb with the street as keywords", () => {
    expect(realestateSearchUrl("12 Smith Street, Paddington NSW 2021")).toBe("https://www.realestate.com.au/buy/in-paddington,+nsw+2021/list-1?keywords=12%20Smith%20Street");
  });

  it("handles suburbs of more than one word, and no postcode", () => {
    expect(realestateSearchUrl("5 Acland St St Kilda VIC")).toBe("https://www.realestate.com.au/buy/in-st+kilda,+vic/list-1?keywords=5%20Acland%20St");
  });

  it("searches a suburb alone, or a postcode alone", () => {
    expect(realestateSearchUrl("Paddington NSW")).toBe("https://www.realestate.com.au/buy/in-paddington,+nsw/list-1");
    expect(realestateSearchUrl("2021")).toBe("https://www.realestate.com.au/buy/in-2021/list-1");
  });

  it("is null without an address", () => {
    expect(realestateSearchUrl("  ")).toBeNull();
    expect(realestateSearchUrl(undefined)).toBeNull();
  });

  it("only ever links to realestate.com.au", () => {
    for (const a of ["12 Smith St, Paddington NSW 2021", "x/../../evil.com", "https://evil.com", "<script>"]) {
      const url = realestateSearchUrl(a);
      expect(url && new URL(url).hostname).toBe("www.realestate.com.au");
    }
  });
});

describe("briefMentionsListing", () => {
  it("spots the listing sites and the word listing", () => {
    expect(briefMentionsListing("Photos are on realestate.com.au")).toBe(true);
    expect(briefMentionsListing("See https://www.domain.com.au/12-smith-st-2019876543")).toBe(true);
    expect(briefMentionsListing("The Listing has a floor plan")).toBe(true);
    expect(briefMentionsListing("Check the listings")).toBe(true);
  });

  it("ignores other text", () => {
    expect(briefMentionsListing("A calm, warm living room. Enlisting help from a builder.")).toBe(false);
    expect(briefMentionsListing("My domain is design")).toBe(false);
    expect(briefMentionsListing(null, undefined, "")).toBe(false);
  });
});

describe("Domain search", () => {
  const address = parseAuAddress("12 Smith Street, Paddington NSW 2021")!;
  const result = (details: Record<string, unknown>, id = 2019876543, media = [{ category: "Image", url: "https://bucket-api.domain.com.au/v1/bucket/image/1.jpg" }]) => ({
    type: "PropertyListing",
    listing: { id, listingType: "Sale", media, propertyDetails: { displayableAddress: "12 Smith Street, Paddington", bedrooms: 3, bathrooms: 2, carspaces: 1, ...details } },
  });

  it("builds a search for the suburb only", () => {
    expect(domainSearchable(address)).toBe(true);
    expect(domainSearchable(parseAuAddress("Paddington NSW"))).toBe(false);
    expect(domainSearchBody(address as Parameters<typeof domainSearchBody>[0], "Sold")).toEqual({ listingType: "Sold", pageSize: 100, locations: [{ state: "NSW", suburb: "Paddington", postCode: "2021", includeSurroundingSuburbs: false }] });
  });

  it("picks the home with the same number and street", () => {
    const raw = [result({ streetNumber: "14", street: "Smith Street", postcode: "2021" }, 1111111), result({ streetNumber: "12", street: "Smith St", postcode: "2021" })];
    expect(pickDomainMatch(raw, address)).toEqual({ id: "2019876543", address: "12 Smith Street, Paddington", photoUrl: "https://bucket-api.domain.com.au/v1/bucket/image/1.jpg", bedrooms: 3, bathrooms: 2, carSpaces: 1, listingType: "Sale" });
  });

  it("never shows someone else's home", () => {
    expect(pickDomainMatch([result({ streetNumber: "12", street: "Smithfield Road" })], address)).toBeNull();
    expect(pickDomainMatch([{ type: "Project", listing: {} }], address)).toBeNull();
    expect(pickDomainMatch(null, address)).toBeNull();
  });

  it("matches the unit when the address has one, and prefers a whole house when it does not", () => {
    const unit = parseAuAddress("3/12 Smith Street, Paddington NSW 2021")!;
    const raw = [result({ unitNumber: "2", streetNumber: "12", street: "Smith Street" }, 2222222), result({ unitNumber: "3", streetNumber: "12", street: "Smith Street" }, 3333333)];
    expect(pickDomainMatch(raw, unit)?.id).toBe("3333333");
    expect(pickDomainMatch([...raw, result({ streetNumber: "12", street: "Smith Street" }, 4444444)], address)?.id).toBe("4444444");
  });

  it("leaves out a photo that is not a secure picture address", () => {
    expect(pickDomainMatch([result({ streetNumber: "12", street: "Smith Street" }, 2019876543, [{ category: "Image", url: "http://insecure/1.jpg" }])], address)?.photoUrl).toBeNull();
  });
});
