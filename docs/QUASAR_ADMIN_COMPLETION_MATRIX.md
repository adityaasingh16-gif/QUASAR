# Admin completion matrix

## Scope and evidence

Functional review of dashboard presentation and visitor integration. Security and authorization review, privilege testing and live database mutation testing were not performed. Their acceptance remains BLOCKED. Source inspection and isolated tests do not establish live persistence.

| Section and controls | Frontend/API evidence | Database / visitor evidence | Acceptance |
|---|---|---|---|
| Revisions & Analytics, refresh and retry | `AdminDashboardPage`, `RevisionList` load revisions and summary independently. Analytics errors now offer retry. | Summary aggregation and current revisions were not checked against live records. | PARTIALLY_IMPLEMENTED |
| Conditions, create closure and cancel | Form posts room, title and effective window; list reloads after changes. Campus-local inputs now convert consistently to UTC. | Public `/conditions/active` returned `{"items":[]}` in the running app. Visitor map details, directory, search and navigation now show matching closures. No live mutation was made. | PARTIALLY_IMPLEMENTED |
| Announcements, publish and cancel | Form and list use existing API functions; campus time conversion now shared. | Landing feed refreshes on updates and polling, with explicit failure state. No populated live announcement verified. | IMPLEMENTED_NOT_VERIFIED |
| Events, create and cancel | Form and status action use existing API functions. Campus-local scheduling now validated. | Landing cards filter cancelled/ended events and display campus-local start time. No populated live event verified. | IMPLEMENTED_NOT_VERIFIED |
| Audit Logs, list | Dashboard requests the first page through `fetchAuditLogs`. | Live audit creation, actor attribution and pagination acceptance remain unverified. | IMPLEMENTED_NOT_VERIFIED |
| Admin Users, list and access actions | Existing list state and API integration retained. | Account changes and persistence were not tested. | IMPLEMENTED_NOT_VERIFIED |
| Login, restore, logout and permission-dependent controls | Security acceptance is outside this functional pass. | No identity or permission tests performed. | BLOCKED |
| Revision and realtime refresh | Public feeds subscribe to outbox updates and poll as a fallback. Route watcher also compares active condition IDs during periodic checks. | Isolated SSE transport and route watcher tests passed; live mutation delivery and multi-tab behavior remain unverified. | PARTIALLY_IMPLEMENTED |

Statuses describe available evidence. PASS is reserved for checks actually performed. No live database writes or administrator changes were made.
