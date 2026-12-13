---
status: in-progress
sprint: '004'
tickets:
- 004-002
- 004-003
---

# Admin user page: use the width, group the cards, add a right-side access panel with a role (admin) toggle

## Context

`/users/:id` (client/src/pages/admin/UserDetailPanel.tsx) is a single
column capped at `maxWidth: 780` inside a 24px-padded content area, so on a
1600px screen half the width is empty and the page is a tall stack of
eight boxes with no grouping: Identity, Credentials, Laptop login, Groups,
LLM Proxy, Student account, Claude, Danger zone (plus External Google,
League staff and Pike13 when present). Each card has its own inline-style
vocabulary (cardStyle / cardTitleStyle duplicated in five files).

There is no way on this page to change the user's **role**, approval
status, or the `allows_*` access flags. "Make admin / Remove admin" exists
only in the per-row "…" menu on `/admin/users` (AdminUsersPanel.tsx
`setRole` → `PUT /api/admin/users/:id { role }`), and only for rows that are
already staff or admin. Instructors who need to be made admins today
(e.g. colin.sepkovic, osvaldo.ruiz after the sign-in fix) have to be found
in the list and promoted from the row menu. Stakeholder request 2026-10-30:
"give me a way to toggle user admin credentials" on the user page, "use
the width better, group things, maybe a right-side menu with toggles".

## Scope

### Layout
- Drop the 780px cap. Page becomes a two-column CSS grid at ≥1100px:
  `minmax(0, 1fr) 340px`, gap 20px, max width ~1440px; single column below
  that (right panel moves to the top, under the header).
- **Header band** (full width): name, role badge, approval pill, cohort,
  created date, all known email addresses on one wrapped line; actions on
  the right: Merge with…, Impersonate, Back to Users.
- **Left column** (work areas, in this order):
  1. *Sign-in & laptop* — merge today's Credentials and Laptop login cards:
     the laptop login *is* the username + password, so show username field,
     password controls, Email credentials…, and the laptop state pill +
     Push now in one card.
  2. *Accounts* — one card with one **row per account kind** instead of
     five boxes: Student Workspace, Claude, League staff, External Google,
     Pike13. Each row: kind, identifier (email / id), status pill, and the
     row's actions (Add / Unsuspend / Disable / Delete). Read-only kinds
     show their "managed elsewhere" note as a muted trailing hint. Hide
     kinds that are absent *and* not addable for this role.
  3. *LLM proxy* — unchanged content (AdminLlmProxyFigures + actions).
  4. *Groups* — unchanged content.
- **Right column** (sticky, `position: sticky; top: 16px`): the new
  **Access panel**, see below, followed by the Danger zone (student only).
- Sections collapsible (chevron in the card title); open/closed state
  persisted per section in localStorage (`admin.userPage.sections`).
- Shared `AdminCard` / `CardTitle` / `Kv` / `StatusPill` components in
  `client/src/pages/admin/ui/` replace the per-file copies in
  UserDetailPanel, UserCredentialsCard, UserLaptopCard, UserGroupsCard,
  UserLlmProxyCard (same look, one definition).

### Access panel (right column)
- **Role**: segmented control Student | Staff | Admin → `PUT /api/admin/users/:id { role }`
  (the same call AdminUsersPanel uses). Apply the server guards in the UI:
  disabled with a title when it is the admin's own row ("Cannot demote your
  own account") or the last active admin; confirm before changing *to*
  admin ("Give <name> full admin access?"). Audit event comes from the
  existing route. Note in the UI that a @jointheleague.org Google sign-in
  may set staff/approved automatically, and that `ADMIN_EMAILS` wins.
- **Approval**: pill + Approve / Deny buttons → existing
  `POST /users/:id/approve` and `/deny-approval` (approve dialog keeps the
  provisionWorkspace / grantLlmProxy checkboxes already used by the users
  list).
- **Access toggles** (switches) → `PATCH /api/admin/users/:id/permissions`:
  League account (`allows_league_account`), LLM proxy (`allows_llm_proxy`),
  OAuth client (`allows_oauth_client`); and Laptop account
  (`allows_laptop_account`) if the permissions route is extended to accept
  it (server: add to PERMISSION_FIELDS + UserService.setPermissions).
  `GET /api/admin/users/:id` must return these flags plus `approval_status`,
  `is_active`, `created_via`, `notification_email` (today it omits them).
- **Account**: Active / Deactivated with the existing soft-delete
  (`DELETE /users/:id`) behind a confirm; cohort select if one is not set.

### Out of scope
- Visual restyle beyond grouping (keep the current palette and inline-style
  approach, or move only the shared pieces to Tailwind classes).
- The LLM proxy page and the users list.

## Verification
- `npx vitest run` in client/ and server/ pass; existing card tests
  (credentials-card, laptop-card, llm-proxy-card test ids) still find their
  elements.
- At 1600×1000 the page uses two columns; at 900px it is one column with the
  access panel first.
- On a student: Role → Admin asks for confirmation, then the header badge
  reads admin and `/admin/users` row shows ADMIN; on the admin's own page
  the control is disabled with the self-demote title; with one admin left,
  Student/Staff are disabled with the last-admin title.
- Toggling LLM proxy on grants a key (existing behaviour) and the LLM card
  updates without reload; toggling League account on provisions a
  Workspace account for a student with a cohort.
