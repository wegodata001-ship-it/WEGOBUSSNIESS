export const collections = {
  users: "users",
  businesses: "businesses",
} as const;

export const businessCollections = {
  members: "members",
  employees: "employees",
  departments: "departments",
  projects: "projects",
  tasks: "tasks",
  comments: "comments",
  meetings: "meetings",
  workSessions: "workSessions",
  logisticsRequests: "logisticsRequests",
  notifications: "notifications",
  notificationDeliveries: "notificationDeliveries",
  activityLogs: "activityLogs",
  settings: "settings",
  documents: "documents",
  payments: "payments",
  paymentAllocations: "paymentAllocations",
  departmentCategories: "departmentCategories",
  clients: "clients",
  businessDocs: "businessDocs",
  termsTemplates: "termsTemplates",
  serviceItems: "serviceItems",
  taskTemplates: "taskTemplates",
  taskStatuses: "taskStatuses",
  movements: "movements",
  leads: "leads",
  leadActions: "leadActions",
  workLogs: "workLogs",
  attendanceRequests: "attendanceRequests",
} as const;

export function userDocPath(userId: string) {
  return `${collections.users}/${userId}`;
}

export function userMembershipsPath(userId: string) {
  return `${userDocPath(userId)}/memberships`;
}

export function userMembershipDocPath(userId: string, businessId: string) {
  return `${userMembershipsPath(userId)}/${businessId}`;
}

export function businessDocPath(businessId: string) {
  return `${collections.businesses}/${businessId}`;
}

export function businessScopedPath(businessId: string, collectionName: string) {
  return `${businessDocPath(businessId)}/${collectionName}`;
}

export function businessMembersPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.members);
}

export function memberDocPath(businessId: string, userId: string) {
  return `${businessMembersPath(businessId)}/${userId}`;
}

export function employeesPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.employees);
}

export function employeeDocPath(businessId: string, employeeId: string) {
  return `${employeesPath(businessId)}/${employeeId}`;
}

export function departmentsPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.departments);
}

export function departmentDocPath(businessId: string, departmentId: string) {
  return `${departmentsPath(businessId)}/${departmentId}`;
}

export function departmentCategoriesPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.departmentCategories);
}

export function departmentCategoryDocPath(businessId: string, categoryId: string) {
  return `${departmentCategoriesPath(businessId)}/${categoryId}`;
}

export function projectsPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.projects);
}

export function projectDocPath(businessId: string, projectId: string) {
  return `${projectsPath(businessId)}/${projectId}`;
}

export function projectSystemFilesPath(businessId: string, projectId: string) {
  return `${projectDocPath(businessId, projectId)}/systemFiles`;
}

export function projectSystemFileDocPath(businessId: string, projectId: string, fileId: string) {
  return `${projectSystemFilesPath(businessId, projectId)}/${fileId}`;
}

export function projectMaintenanceLogsPath(businessId: string, projectId: string) {
  return `${projectDocPath(businessId, projectId)}/maintenanceLogs`;
}

export function projectMaintenanceLogDocPath(businessId: string, projectId: string, logId: string) {
  return `${projectMaintenanceLogsPath(businessId, projectId)}/${logId}`;
}

export function projectCredentialsPath(businessId: string) {
  return `${businessDocPath(businessId)}/projectCredentials`;
}

export function projectCredentialsDocPath(businessId: string, projectId: string) {
  return `${projectCredentialsPath(businessId)}/${projectId}`;
}

/** Access rows of a project (user type, username, encrypted password…) — Admin SDK only. */
export function projectAccessRowsPath(businessId: string, projectId: string) {
  return `${projectCredentialsDocPath(businessId, projectId)}/rows`;
}

/** "עדכונים ותיקונים": fixes made to the project's system. */
export function projectFixesPath(businessId: string, projectId: string) {
  return `${projectDocPath(businessId, projectId)}/fixes`;
}

/** "עדכונים ותיקונים": system releases (each with a required document). */
export function projectReleasesPath(businessId: string, projectId: string) {
  return `${projectDocPath(businessId, projectId)}/releases`;
}

export function tasksPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.tasks);
}

export function taskDocPath(businessId: string, taskId: string) {
  return `${tasksPath(businessId)}/${taskId}`;
}

export function taskCommentsPath(businessId: string, taskId: string) {
  return `${taskDocPath(businessId, taskId)}/${businessCollections.comments}`;
}

export function taskActivityPath(businessId: string, taskId: string) {
  return `${taskDocPath(businessId, taskId)}/activity`;
}

export function taskAttachmentsPath(businessId: string, taskId: string) {
  return `${taskDocPath(businessId, taskId)}/attachments`;
}

export function taskAttachmentDocPath(businessId: string, taskId: string, attachmentId: string) {
  return `${taskAttachmentsPath(businessId, taskId)}/${attachmentId}`;
}

export function taskLinksPath(businessId: string, taskId: string) {
  return `${taskDocPath(businessId, taskId)}/links`;
}

export function taskLinkDocPath(businessId: string, taskId: string, linkId: string) {
  return `${taskLinksPath(businessId, taskId)}/${linkId}`;
}

export function taskReadDocPath(businessId: string, taskId: string, userId: string) {
  return `${taskDocPath(businessId, taskId)}/reads/${userId}`;
}

export function meetingsPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.meetings);
}

export function meetingDocPath(businessId: string, meetingId: string) {
  return `${meetingsPath(businessId)}/${meetingId}`;
}

export function workSessionsPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.workSessions);
}

export function workSessionDocPath(businessId: string, sessionId: string) {
  return `${workSessionsPath(businessId)}/${sessionId}`;
}

export function logisticsRequestsPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.logisticsRequests);
}

export function logisticsRequestDocPath(businessId: string, requestId: string) {
  return `${logisticsRequestsPath(businessId)}/${requestId}`;
}

export function notificationsPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.notifications);
}

export function notificationDocPath(businessId: string, notificationId: string) {
  return `${notificationsPath(businessId)}/${notificationId}`;
}

export function notificationDeliveriesPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.notificationDeliveries);
}

export function notificationDeliveryDocPath(businessId: string, deliveryId: string) {
  return `${notificationDeliveriesPath(businessId)}/${deliveryId}`;
}

export function businessNotificationSettingsPath(businessId: string) {
  return businessSettingsDocPath(businessId, "notifications");
}

export function activityLogsPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.activityLogs);
}

export function activityLogDocPath(businessId: string, logId: string) {
  return `${activityLogsPath(businessId)}/${logId}`;
}

export function businessSettingsPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.settings);
}

export function businessSettingsDocPath(businessId: string, docId = "general") {
  return `${businessSettingsPath(businessId)}/${docId}`;
}

export function documentsPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.documents);
}

export function documentDocPath(businessId: string, documentId: string) {
  return `${documentsPath(businessId)}/${documentId}`;
}

export function paymentsPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.payments);
}

export function paymentDocPath(businessId: string, paymentId: string) {
  return `${paymentsPath(businessId)}/${paymentId}`;
}

export function clientsPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.clients);
}

export function clientDocPath(businessId: string, clientId: string) {
  return `${clientsPath(businessId)}/${clientId}`;
}

export function businessDocsPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.businessDocs);
}

export function businessDocumentDocPath(businessId: string, docId: string) {
  return `${businessDocsPath(businessId)}/${docId}`;
}

export function termsTemplatesPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.termsTemplates);
}

export function serviceItemsPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.serviceItems);
}

export function taskTemplatesPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.taskTemplates);
}

export function paymentAllocationsPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.paymentAllocations);
}

export function taskStatusesPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.taskStatuses);
}

export function taskStatusDocPath(businessId: string, statusId: string) {
  return `${taskStatusesPath(businessId)}/${statusId}`;
}

export function movementsPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.movements);
}

export function movementDocPath(businessId: string, movementId: string) {
  return `${movementsPath(businessId)}/${movementId}`;
}

export function leadsPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.leads);
}

export function leadDocPath(businessId: string, leadId: string) {
  return `${leadsPath(businessId)}/${leadId}`;
}

export function leadActionsPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.leadActions);
}

export function leadActionDocPath(businessId: string, actionId: string) {
  return `${leadActionsPath(businessId)}/${actionId}`;
}

export function leadListsDocPath(businessId: string) {
  return businessSettingsDocPath(businessId, "leadLists");
}

export function leadActivityPath(businessId: string, leadId: string) {
  return `${leadDocPath(businessId, leadId)}/activity`;
}

export function workLogsPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.workLogs);
}

export function workLogDocPath(businessId: string, logId: string) {
  return `${workLogsPath(businessId)}/${logId}`;
}

/** Employee requests to add a missed attendance shift (server routes only). */
export function attendanceRequestsPath(businessId: string) {
  return businessScopedPath(businessId, businessCollections.attendanceRequests);
}

export function attendanceRequestDocPath(businessId: string, requestId: string) {
  return `${attendanceRequestsPath(businessId)}/${requestId}`;
}
