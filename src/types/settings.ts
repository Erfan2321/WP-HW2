export type ReviewIntervalUnit = 'days' | 'minutes';

export const DEFAULT_TIMED_MODE_SECONDS = 15 as const;

export interface AppSettings {
  intervalUnit: ReviewIntervalUnit;
  timedModeSeconds: number;
}
