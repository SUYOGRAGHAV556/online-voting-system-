import { describe, expect, it } from "vitest";
import { isElectionClosed, isVotingOpen, voterRegistrationSchema } from "./schemas";

describe("election time boundaries", () => {
  const startsAt = "2026-12-08T10:00:00.000Z";
  const endsAt = "2026-12-08T11:00:00.000Z";

  it("opens at the exact start and closes at the exact end", () => {
    expect(isVotingOpen(startsAt, endsAt, Date.parse(startsAt))).toBe(true);
    expect(isVotingOpen(startsAt, endsAt, Date.parse(endsAt))).toBe(false);
    expect(isElectionClosed(endsAt, Date.parse(endsAt))).toBe(true);
  });

  it("rejects malformed or inverted date windows", () => {
    expect(isVotingOpen("not-a-date", endsAt)).toBe(false);
    expect(isVotingOpen(endsAt, startsAt)).toBe(false);
  });
});

describe("voter registration validation", () => {
  it("normalizes roll numbers and rejects malformed values", () => {
    expect(voterRegistrationSchema.parse({
      fullName: "Riya Shah",
      rollNumber: "cs-21/004",
      age: "21",
      department: "Computer Science",
    })).toEqual({
      fullName: "Riya Shah",
      rollNumber: "CS-21/004",
      age: 21,
      department: "Computer Science",
    });
    expect(voterRegistrationSchema.safeParse({
      fullName: "Riya",
      rollNumber: "?",
      age: 21,
      department: "Computer Science",
    }).success)
      .toBe(false);
  });
});
