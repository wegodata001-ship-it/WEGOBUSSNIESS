const ONES = ["", "א", "ב", "ג", "ד", "ה", "ו", "ז", "ח", "ט"];
const TENS = ["", "י", "כ", "ל", "מ", "נ", "ס", "ע", "פ", "צ"];
const HUNDREDS = ["", "ק", "ר", "ש", "ת"];

/** 3 → "ג׳", 15 → "ט״ו", 787 → "תשפ״ז" (numbers below 1000, as in Hebrew dates). */
export function hebrewNumeral(value: number) {
  let rest = Math.floor(value) % 1000;
  let letters = "";
  while (rest >= 400) {
    letters += "ת";
    rest -= 400;
  }
  letters += HUNDREDS[Math.floor(rest / 100)];
  rest %= 100;
  if (rest === 15 || rest === 16) {
    letters += rest === 15 ? "טו" : "טז";
  } else {
    letters += TENS[Math.floor(rest / 10)] + ONES[rest % 10];
  }
  if (!letters) return "";
  return letters.length === 1 ? `${letters}׳` : `${letters.slice(0, -1)}״${letters.slice(-1)}`;
}

/** The Hebrew-calendar date written in Hebrew letters: "ג׳ בטבת תשפ״ז". Empty when Intl lacks the calendar. */
export function hebrewCalendarDate(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  try {
    const parts = new Intl.DateTimeFormat("he-IL-u-ca-hebrew", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
      .formatToParts(new Date(Date.UTC(year, month - 1, day, 12)));
    const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
    const hebrewDay = Number(get("day"));
    const hebrewYear = Number(get("year"));
    const monthName = get("month");
    if (!hebrewDay || !hebrewYear || !monthName) return "";
    return `${hebrewNumeral(hebrewDay)} ב${monthName} ${hebrewNumeral(hebrewYear)}`;
  } catch {
    return "";
  }
}
