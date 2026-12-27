import { describe, expect, it } from "vitest";
import { findAutoLinkableFlats } from "./flat-link";

describe("findAutoLinkableFlats", () => {
  it("matches unlinked flats in the same society by verified email regardless of case", () => {
    const matches = findAutoLinkableFlats({
      callerUserId: "u-sec",
      callerEmail: "Sec@HillView.com",
      callerSocietyId: "s3",
      flats: [
        {
          path: "flats/f1",
          id: "f1",
          data: { society_id: "s3", owner_email: " sec@hillview.com ", resident_user_id: null },
        },
        {
          path: "societies/s3/flats/f2",
          id: "f2",
          data: { society_id: "s3", owner_email: "sec@hillview.com", resident_user_id: "" },
        },
      ],
    });

    expect(matches.map((m) => m.id)).toEqual(["f1", "f2"]);
  });

  it("never steals flats already linked to another UID or belonging to another society", () => {
    const matches = findAutoLinkableFlats({
      callerUserId: "u-sec",
      callerEmail: "sec@hillview.com",
      callerSocietyId: "s3",
      flats: [
        {
          path: "flats/f-owned",
          id: "f-owned",
          data: { society_id: "s3", owner_email: "sec@hillview.com", resident_user_id: "u-other" },
        },
        {
          path: "flats/f-other-soc",
          id: "f-other-soc",
          data: { society_id: "s4", owner_email: "sec@hillview.com", resident_user_id: null },
        },
        {
          path: "flats/f-no-email",
          id: "f-no-email",
          data: { society_id: "s3", owner_email: null, resident_user_id: null },
        },
      ],
    });

    expect(matches).toEqual([]);
  });
});
