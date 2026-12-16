export const parseDateKey = (key: string, fallbackDate: Date = new Date()): Date => {
  if (!key) {
    return new Date(fallbackDate);
  }

  const [yearString, monthString, dayString] = key.split("-");
  const year = Number(yearString);
  const month = Number(monthString);
  const day = Number(dayString);

  const parsed = new Date(year, (month || 1) - 1, day || 1);
  if (Number.isNaN(parsed.getTime())) {
    return new Date(fallbackDate);
  }

  return parsed;
};

const DATE_KEY_PATTERN = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;

// Strict counterpart of parseDateKey: returns null instead of a fallback.
// Builds the date from its parts in LOCAL time. `new Date("2025-01-01")` must
// not be used for date keys: it parses as UTC midnight, which is still the
// previous day (and, on the 1st, the previous month or year) west of UTC.
export const parseDateKeyStrict = (key: string): Date | null => {
  const match = DATE_KEY_PATTERN.exec(key);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(year, month - 1, day);

  // Reject overflowed dates such as 2025-02-30, which Date silently rolls over.
  if (parsed.getFullYear() !== year || parsed.getMonth() !== month - 1 || parsed.getDate() !== day) {
    return null;
  }
  return parsed;
};
