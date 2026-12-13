import type { Metadata } from "next";
import { BrandLogo } from "@/components/ui/brand-logo";

export const metadata: Metadata = {
  title: "מדיניות פרטיות | WEGO Business",
  description: "מדיניות הפרטיות של מערכת WEGO Business",
};

const CONTACT_EMAIL = "wego.business.official@gmail.com";
const UPDATED = "13.12.2026";

const sections: Array<{ title: string; body: string[] }> = [
  {
    title: "מי אנחנו",
    body: [
      "WEGO Business מפעילה את מערכת הניהול הפנימית של המשרד בכתובת wegobiz.app. מדיניות זו מסבירה איזה מידע אישי נשמר במערכת, למה, ואיך אפשר לבקש לעיין בו או למחוק אותו.",
    ],
  },
  {
    title: "איזה מידע אנחנו אוספים",
    body: [
      "פרטי פנייה שהשארתם לנו – שם, טלפון, דוא\"ל ותשובות לשאלות בטופס – כאשר מילאתם טופס פרסום בפייסבוק או באינסטגרם (Meta Lead Ads), פניתם אלינו בטלפון, בוואטסאפ או באתר.",
      "פרטים טכניים על הפרסום שממנו הגעתם (שם הקמפיין, המודעה והטופס), כפי שמועברים אלינו מ-Meta.",
      "תיעוד הקשר איתכם: מועדי שיחות, תוצאת השיחה והערות של צוות המשרד.",
      "עבור עובדי המשרד: פרטי חשבון המשתמש והפעילות במערכת.",
      "מיקום (לעובדי המשרד בלבד): המיקום נשמר רק בלחיצה על \"כניסה לעבודה\", ובהסכמת העובד – פעם אחת, יחד עם מקום העבודה שנבחר. אין מעקב רציף אחרי המיקום, והעובד יכול לבחור לא לשתף אותו.",
    ],
  },
  {
    title: "למה אנחנו משתמשים במידע",
    body: [
      "כדי לחזור אליכם בעקבות הפנייה, לתאם פגישות ולתת לכם את השירות שביקשתם.",
      "כדי לנהל את העבודה הפנימית של המשרד ולוודא שאף פנייה לא נשכחת.",
      "איננו מוכרים את המידע ואיננו משתמשים בו לפרסום של גורמים אחרים.",
    ],
  },
  {
    title: "שיתוף ואחסון",
    body: [
      "המידע נשמר בשירותי ענן מאובטחים (Google Firebase ו-Vercel) ונגיש רק לעובדי המשרד המורשים לכך.",
      "מידע מטפסי פרסום מתקבל מ-Meta Platforms בהתאם להרשאות שהעסק נתן, ומשמש רק לטיפול בפנייה.",
      "נשתף מידע עם גורם אחר רק אם נידרש לכך על פי דין.",
    ],
  },
  {
    title: "כמה זמן נשמר המידע",
    body: ["פרטי פנייה נשמרים כל עוד הם נדרשים לטיפול בה ולניהול הקשר העסקי, ולאחר מכן נמחקים לפי בקשה או במסגרת ניקוי תקופתי."],
  },
  {
    title: "הזכויות שלכם",
    body: [
      `אפשר לבקש לעיין במידע שנשמר עליכם, לתקן אותו או למחוק אותו בפנייה לכתובת ${CONTACT_EMAIL}. נטפל בבקשה בתוך זמן סביר.`,
      "מחיקת נתונים שהגיעו מפייסבוק או מאינסטגרם: שלחו לנו בקשה בדוא\"ל עם השם ומספר הטלפון שהשארתם, ונמחק את הפנייה וכל התיעוד שלה מהמערכת.",
    ],
  },
  {
    title: "יצירת קשר",
    body: [`לכל שאלה על מדיניות זו: ${CONTACT_EMAIL}`],
  },
];

export default function PrivacyPage() {
  return (
    <main dir="rtl" className="min-h-dvh bg-[var(--app-bg)] px-4 py-10 text-[var(--text)] sm:px-8">
      <article className="mx-auto max-w-3xl rounded-[28px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow)] sm:p-10">
        <header className="mb-8 flex items-center gap-4">
          <BrandLogo size={56} ring />
          <div>
            <h1 className="text-2xl font-bold sm:text-3xl">מדיניות פרטיות</h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">WEGO Business · עודכן לאחרונה: {UPDATED}</p>
          </div>
        </header>
        <div className="space-y-7">
          {sections.map((section) => (
            <section key={section.title}>
              <h2 className="mb-2 text-lg font-semibold">{section.title}</h2>
              <div className="space-y-2 text-sm leading-7 text-[var(--text-soft)]">
                {section.body.map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </div>
            </section>
          ))}
        </div>
      </article>
    </main>
  );
}
