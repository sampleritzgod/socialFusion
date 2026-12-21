---
name: socialfusion-tenant-security
description: Secures SocialFusion organization tenancy, Auth.js sessions, membership checks, RBAC, Prisma queries, API authorization, secrets, and cross-tenant tests. Use whenever implementing or reviewing authentication, organizations, accounts, posts, media, approvals, calendar, or any protected data operation.
---

# SocialFusion Tenant Security

## Objective
Prevent cross-organization data exposure and privilege escalation. Tenant isolation is a correctness requirement and must be designed into every query and mutation.

## Repository facts
Root `AGENTS.md` is authoritative. Current security building blocks on `main`:
- Auth.js v5 Credentials provider with JWT sessions (7-day `maxAge`) in `src/auth.ts`; DB user revalidation in `src/lib/dal.ts`.
- Organization-scoped roles: `OWNER`, `ADMIN`, `EDITOR`, `VIEWER`. `Approver` is the `post:approve` capability (`OWNER`/`ADMIN`), not a stored role.
- Permission matrix in `src/lib/permissions.ts` (`org:update` is `OWNER`-only).
- `sf_active_org` cookie is an untrusted UI preference, never an authorization token.
- Prisma organization-owned models: `Organization`, `OrganizationMember`, `SocialAccount`, `Post`, `PostTarget`, `Media`, `Approval`, `AnalyticsSnapshot`.
- Preserve existing schema naming and Prisma 7 conventions. Inspect actual current source before coding.

## Required authorization sequence
For every protected request:
1. Resolve the authenticated user from the server-side Auth.js session.
2. Resolve the organization selected by the route/context.
3. Query membership by both authenticated `userId` and `organizationId`.
4. Deny access if membership does not exist.
5. Check permission using the centralized server-side permission policy.
6. Parse all body, path, and query input with Zod.
7. Call a service with a trusted context such as `{ userId, organizationId, role }`.
8. Ensure every data read, update, delete, and nested relation is scoped to the trusted organization.

Do not accept a browser-supplied organizationId as proof of membership. It may be used as a selector only after membership is verified.

## Prisma and tenant data rules
- Include `organizationId` in every tenant-owned query filter.
- Use composite relations such as `[organizationId, postId]` and `[organizationId, socialAccountId]` where supported by the current schema.
- For nested writes, verify every referenced ID belongs to the same organization.
- Never fetch by a bare post/account/media/approval ID and assume the caller is authorized.
- For mutations, include tenant scope in the update/delete predicate; verify affected-row count.
- Use transactions where a logical operation modifies multiple rows.
- Prevent users from removing/demoting the last organization owner.
- Re-check role/membership from the database on protected requests; JWT session must not be the source of truth for organization roles.

## Role model
Use the 4 stored roles (`OWNER`, `ADMIN`, `EDITOR`, `VIEWER`); `Approver` is implemented as the `post:approve` capability on `OWNER` and `ADMIN` (do not add a separate `APPROVER` enum without an approved migration).

Before changing a permission:
- identify the affected UI and API routes;
- update one central permission matrix;
- add allow/deny tests for every role;
- verify owner/admin restrictions and self-service edge cases.

Hiding a button is never an authorization control.

## Secret handling
- Server-only imports for database, token decryption, provider secrets, and privileged services.
- Never expose accessTokenEnc, refreshTokenEnc, encryption keys, OAuth client secrets, password hashes, or sensitive provider payloads to clients.
- Never log credentials, raw OAuth responses, tokens, or passwords.
- Do not create `NEXT_PUBLIC_` variables for secrets.
- OAuth state must be unpredictable, short-lived, single-use, and bound to the initiating user and organization; use PKCE where the provider supports it.
- Validate callback origin/redirect URI and handle provider error callbacks safely.

## Mandatory negative tests
For every tenant-scoped feature, test:
- User from organization A cannot list/read organization B records.
- User from A cannot update/delete B's post, account, media, approval, or target by guessing an ID.
- User cannot attach B's social account to A's post.
- User cannot attach B's media to A's post.
- User cannot approve/reject an approval in B.
- Calendar/dashboard filters cannot leak records from B.
- A member with VIEWER role cannot invoke editor/admin/owner mutations directly through the API.
- A user removed from an organization loses access despite having an old JWT session.

Test the service/API boundary, not only client navigation.

## Review checklist
Before finishing any auth/data task, verify:
- session resolved server-side;
- membership resolved for the selected organization;
- role permission enforced in server code;
- every query and nested write is tenant-scoped;
- referenced IDs belong to the same tenant;
- input validated;
- errors do not reveal foreign record existence unnecessarily;
- secrets excluded from client and logs;
- cross-tenant and role-denial tests exist and have been run.

Never claim the tenant boundary is secure because IDs are hard to guess. Use authorization and scope predicates.
