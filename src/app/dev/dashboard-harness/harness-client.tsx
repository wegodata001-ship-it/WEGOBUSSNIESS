"use client";

import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  FolderKanban,
  ListTodo,
  PlayCircle,
} from "lucide-react";
import { ControlCenterDashboard } from "@/components/admin/control-center-dashboard";

const counts = {
  tasksToday: 8,
  todo: 12,
  inProgress: 5,
  overdue: 3,
  completedThisMonth: 17,
  activeProjects: 6,
};

export function DashboardHarnessClient() {
  return (
    <main className="min-h-screen bg-[#F8FAFC] p-4 md:p-8">
      <ControlCenterDashboard
        labels={{
          hello: "שלום, סהם",
          subtitle: "סיכום תפעולי — לחיצה על כרטיס פותחת את הרשימה המסוננת",
          newTask: "משימה",
          newProject: "+ פרויקט",
          newMeeting: "+ פגישה",
          showAll: "הצג הכל",
          cards: [
            { key: "today", label: "משימות היום", hint: "לפי תאריך העבודה של היום", href: "#", icon: ClipboardList, tone: "info", valueKey: "tasksToday" },
            { key: "todo", label: "לביצוע", hint: "טרם התחיל הביצוע", href: "#", icon: ListTodo, valueKey: "todo" },
            { key: "progress", label: "בביצוע", hint: "סטטוס עבודה: בביצוע", href: "#", icon: PlayCircle, tone: "info", valueKey: "inProgress" },
            { key: "overdue", label: "באיחור", hint: "לא הושלמו ועברו את הדדליין", href: "#", icon: AlertTriangle, tone: "danger", valueKey: "overdue" },
            { key: "doneMonth", label: "הושלמו החודש", hint: "לפי תאריך השלמה בחודש הנוכחי", href: "#", icon: CheckCircle2, tone: "success", valueKey: "completedThisMonth" },
            { key: "projects", label: "פרויקטים פעילים", hint: "סטטוס פרויקט פעיל", href: "#", icon: FolderKanban, valueKey: "activeProjects" },
          ],
          attentionTitle: "משימות שדורשות טיפול",
          projectsTitle: "פרויקטים פעילים",
          activityTitle: "פעילות אחרונה",
          meetingsTitle: "פגישות קרובות",
          emptyAttention: "אין משימות שדורשות טיפול כרגע",
          emptyProjects: "אין פרויקטים פעילים להצגה",
          emptyActivity: "אין פעילות אחרונה",
          emptyMeetings: "אין פגישות קרובות",
          statusLabel: (status) => status,
          relativeTime: () => "לפני שעה",
        }}
        counts={counts}
        attention={[
          { id: "1", title: "תיקון באג תשלומים", assigneeName: "יוסי", dueDate: "2026-11-20", status: "TODO" },
          { id: "2", title: "עדכון דף נחיתה", assigneeName: "נועה", dueDate: "2026-11-28", status: "IN_PROGRESS" },
          { id: "3", title: "אישור הצעת מחיר", assigneeName: "דנה", dueDate: "2026-11-30", status: "WAITING" },
        ]}
        projects={[
          { id: "p1", name: "WEGO Business", status: "ACTIVE", progress: 72 },
          { id: "p2", name: "אתר לקוח א", status: "ACTIVE", progress: 40 },
          { id: "p3", name: "תחזוקה חודשית", status: "ACTIVE", progress: 15 },
        ]}
        meetings={[
          { id: "m1", title: "סטטוס שבועי", date: "2026-11-30", startTime: "14:00" },
          { id: "m2", title: "פגישת לקוח", date: "2026-12-01", startTime: "10:30" },
        ]}
        activity={[
          { id: "a1", businessId: "b", actorUserId: "u", action: "updateTask", entityType: "task", entityId: "1", message: "עודכן סטטוס משימה: תיקון באג תשלומים", createdAt: new Date() },
          { id: "a2", businessId: "b", actorUserId: "u", action: "createProject", entityType: "project", entityId: "p2", message: "נוצר פרויקט: אתר לקוח א", createdAt: new Date() },
        ]}
        canCreateTask
        canCreateProject
        canCreateMeeting
        canViewActivity
        canViewMeetings
        canViewProjects
      />
    </main>
  );
}
