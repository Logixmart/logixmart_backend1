/** Fixed curriculum keys shared with the admin panel and public website. */
export const COURSE_DURATIONS = ['45 Days', '3 Months', '6 Months'] as const;

export type CourseDurationKey = (typeof COURSE_DURATIONS)[number];

export interface CourseDurationModule {
  title: string;
  topics: string[];
}

/** All three keys are always present; any of them may hold an empty array. */
export type CourseDurations = Record<CourseDurationKey, CourseDurationModule[]>;

/** Related course fields attached to course application responses. */
export const COURSE_SELECT = {
  id: true,
  title: true,
  category: true,
  icon: true,
} as const;

export function isCourseDurationKey(value: string): value is CourseDurationKey {
  return (COURSE_DURATIONS as readonly string[]).includes(value);
}
