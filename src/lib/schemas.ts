import { z } from "zod";

export const electionFormSchema = z.object({
  title: z.string().trim().min(3, "Use at least 3 characters.").max(120),
  startsAt: z.string().min(1, "Choose a start time."),
  endsAt: z.string().min(1, "Choose an end time."),
}).refine(
  (value) => Number.isFinite(Date.parse(value.startsAt))
    && Number.isFinite(Date.parse(value.endsAt))
    && Date.parse(value.startsAt) < Date.parse(value.endsAt),
  { message: "The end time must be after the start time.", path: ["endsAt"] },
);

export const voterRegistrationSchema = z.object({
  fullName: z.string().trim().min(2).max(100)
    .regex(/^[\p{L}][\p{L} .'-]{1,98}$/u, "Enter a valid name."),
  rollNumber: z.string().trim().toUpperCase()
    .regex(/^[A-Z0-9/-]{2,32}$/, "Use 2–32 letters, numbers, / or -."),
  age: z.coerce.number().int().min(16, "Enter a valid age.").max(100, "Enter a valid age."),
  department: z.string().trim().min(2, "Enter your department.").max(100),
});

export const candidateSchema = z.object({
  name: z.string().trim().min(1).max(100),
  party: z.string().trim().max(80),
  photo: z.custom<File | null>((value) => value === null || (typeof File !== "undefined" && value instanceof File)),
  partyLogo: z.custom<File | null>((value) => value === null || (typeof File !== "undefined" && value instanceof File)),
});

export const complaintSchema = z.object({
  message: z.string().trim().min(10, "Please share a little more detail.").max(2000),
});

export function isVotingOpen(startsAt: string, endsAt: string, now = Date.now()) {
  const start = Date.parse(startsAt);
  const end = Date.parse(endsAt);
  return Number.isFinite(start) && Number.isFinite(end) && start <= now && now < end;
}

export function isElectionClosed(endsAt: string, now = Date.now()) {
  const end = Date.parse(endsAt);
  return Number.isFinite(end) && now >= end;
}

export function formatRemainingTime(target: string, now = Date.now()) {
  const remaining = Math.max(0, Date.parse(target) - now);
  const days = Math.floor(remaining / 86_400_000);
  const hours = Math.floor((remaining % 86_400_000) / 3_600_000);
  const minutes = Math.floor((remaining % 3_600_000) / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1_000);
  return { days, hours, minutes, seconds, total: remaining };
}
