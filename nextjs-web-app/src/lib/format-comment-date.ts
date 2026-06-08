import {
  differenceInCalendarDays,
  differenceInMinutes,
  format,
  isThisYear,
  isToday,
  isYesterday,
} from "date-fns";
import { he } from "date-fns/locale";

/**
 * Facebook-style relative timestamp for a comment, localized to Hebrew via
 * date-fns' `he` locale. Accepts a Date, ISO string, or epoch ms. Examples:
 * "עכשיו", "לפני 5 דקות", "היום 14:30", "אתמול 09:10", "לפני 3 ימים",
 * "8 ביוני, 14:30", or "8 ביוני 2024, 14:30" for older years.
 */
export const formatCommentDate = (date: Date | string | number): string => {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return "";

  const now = new Date();
  const minutes = differenceInMinutes(now, d);

  if (minutes < 1) return "עכשיו";
  if (minutes < 60) return minutes === 1 ? "לפני דקה" : `לפני ${minutes} דקות`;
  if (isToday(d)) return `היום ${format(d, "HH:mm")}`;
  if (isYesterday(d)) return `אתמול ${format(d, "HH:mm")}`;

  const days = differenceInCalendarDays(now, d);
  if (days >= 2 && days <= 6) return `לפני ${days} ימים`;

  // Hebrew letters are non-ASCII, so date-fns treats the "ב" prefix as a literal.
  if (isThisYear(d)) return format(d, "d בMMMM, HH:mm", { locale: he });
  return format(d, "d בMMMM yyyy, HH:mm", { locale: he });
};
