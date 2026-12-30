# CareFlow

## Smart Hospital Appointment & Patient Flow Management System

CareFlow is a focused hospital outpatient appointment and patient-flow
platform evolving from the existing CareQueue NestJS REST API.

The current priority is to finish and stabilize the backend before
starting the final-term frontend work.

> **Status (2026-12-30):** Backend freeze candidate. Waitlist slot
> recovery and queue position/ETA are implemented, migrated and tested
> (31 unit tests; live integration flow verified against PostgreSQL).
> Frontend, Figma, Docker and deployment are the next phase.

------------------------------------------------------------------------

## 1. Current project decisions

  -----------------------------------------------------------------------
  Area                                Decision
  ----------------------------------- -----------------------------------
  Project name                        CareFlow

  Product scope                       Hospital outpatient appointments
                                      and patient flow

  Backend foundation                  Keep existing NestJS modular
                                      monolith

  Database                            PostgreSQL

  ORM                                 TypeORM

  Authentication                      Existing JWT authentication and
                                      role guards

  Signature feature 1                 Appointment cancellation recovery
                                      using a waitlist

  Signature feature 2                 Queue visibility and estimated
                                      waiting time

  SMS provider                        SSL Wireless only, if needed later

  SMS/API key integration             Not required now; postpone until
                                      explicitly needed

  Frontend                            Next.js, after backend
                                      stabilization

  Design                              Figma before frontend coding

  Team                                Four members including the team
                                      lead

  Team lead                           Owns integration and most bonus
                                      requirements

  Current deadline                    Finish backend work today,
                                      prioritizing essential
                                      functionality
  -----------------------------------------------------------------------

### Scope control

Do not turn CareFlow into a full hospital ERP. Do not add inpatient
management, pharmacy, laboratory, billing, AI diagnosis, microservices,
or other large modules for this release.

Do not add Redis, BullMQ, WebSockets, or external APIs unless a
demonstrated requirement makes them necessary. Start with the simplest
reliable implementation.

------------------------------------------------------------------------

## 2. Product goal

CareFlow should help patients and hospital staff coordinate outpatient
appointments and understand queue progress.

The product focuses on:

1.  Doctor and appointment management.
2.  Appointment cancellation recovery.
3.  Queue status and estimated waiting time.
4.  Role-specific workflows for patients, receptionists, doctors and
    admins.

### Feature 1 --- Appointment cancellation recovery

When a booked appointment is cancelled:

1.  Identify the released doctor slot.
2.  Find eligible patients on the waitlist for that doctor and
    acceptable time.
3.  Create a time-limited offer for the next eligible patient.
4.  Show the offer inside the application.
5.  Let the patient accept or decline.
6.  On acceptance, recheck and reserve the slot in a database
    transaction.
7.  If the offer expires or is declined, offer the slot to the next
    eligible patient.

Business rules:

-   The database is the source of truth.
-   A notification never reserves an appointment slot.
-   Only one active offer should control a released slot at a time.
-   Acceptance must revalidate slot availability inside a transaction.
-   Expired or declined offers cannot be accepted.
-   Repeated requests must not create duplicate active offers.
-   If nobody accepts, the slot remains available for normal booking.

Initial implementation should use in-app offers. SMS is not required to
complete this feature.

### Feature 2 --- Queue visibility and estimated waiting time

Use the existing queue-ticket and appointment data wherever possible.

Display:

-   Patient's own token.
-   Currently serving token.
-   Number of patients ahead.
-   Queue status.
-   Estimated waiting time.

Use actual completed consultation durations when sufficient history
exists. Otherwise use a documented fallback estimate. Clearly label the
value as an estimate, not a guaranteed consultation time.

Start with an authorized REST endpoint and modest frontend polling. Do
not introduce WebSockets or Redis Pub/Sub unless polling is shown to be
insufficient.

------------------------------------------------------------------------

## 3. Existing backend foundation

The supplied backend already contains these modules:

-   `auth`
-   `users`
-   `patients`
-   `doctors`
-   `departments`
-   `specializations`
-   `slots`
-   `appointments`
-   `queue-tickets`
-   `audit-logs`

It uses NestJS, TypeScript, PostgreSQL, TypeORM, JWT authentication, DTO
validation, migrations and Swagger.

The existing scheduling and queue workflows contain database transaction
and locking logic. Preserve and test these protections instead of
replacing them unnecessarily.

### Existing API route groups

  Module            Route group
  ----------------- --------------------
  Authentication    `/auth`
  Users             `/users`
  Patients          `/patients`
  Doctors           `/doctors`
  Departments       `/departments`
  Specializations   `/specializations`
  Doctor slots      `/slots`
  Appointments      `/appointments`
  Queue tickets     `/queue-tickets`
  Audit logs        `/audit-logs`

Swagger documentation is available at `/docs` when the backend is
running. Check the controllers and Swagger definitions for exact DTOs
and role permissions.

### Waitlist and health API additions (implemented)

  -------------------------------------------------------------------------------------
  Feature                 Proposed endpoint                     Purpose
  ----------------------- ------------------------------------- -----------------------
  Waitlist                `POST /waitlist`                      Patient joins a
                                                                waitlist

  Waitlist                `GET /waitlist/me`                    Patient views own
                                                                waitlist entries

  Waitlist                `DELETE /waitlist/:id`                Patient leaves a
                                                                waitlist

  Offers                  `GET /waitlist/offers/me`             Patient views own
                                                                offers

  Offers                  `POST /waitlist/offers/:id/accept`    Patient accepts an
                                                                offer

  Offers                  `POST /waitlist/offers/:id/decline`   Patient declines an
                                                                offer

  Queue                   Existing queue responses extended    patientsAhead,
                                                                currentlyServingToken,
                                                                estimatedWaitMinutes,
                                                                etaBasis
  Waitlist (staff)        `GET /waitlist`                      Reception/admin board
  Health                  `GET /health/live`, `/health/ready`  Liveness / readiness
  -------------------------------------------------------------------------------------

Prefer extending existing queue endpoints instead of creating redundant
endpoints.

------------------------------------------------------------------------

## 4. Backend completion plan

The immediate goal is to finish the backend today without unnecessary
refactoring.

### Step 1 --- Establish baseline

-   [x] Confirm the correct repository folder and branch.
-   [x] Confirm `.env` is not tracked by Git.
-   [x] Install dependencies from the lockfile.
-   [x] Run the build and record the result.
-   [x] Run lint and record the result.
-   [x] Run unit tests and record the result.
-   [x] Run end-to-end tests if the local database is ready.
-   [x] Verify database migrations.
-   [x] Start the API and open Swagger.

Commands:

``` bash
npm ci
npm run build
npm run lint
npm run test
```

### Step 2 --- Fix essential backend issues

Prioritize issues that can break frontend integration or compromise
correctness:

-   [x] Fix critical role and profile consistency problems.
-   [x] Revalidate active user, patient and doctor status inside
    critical transactions.
-   [x] Verify appointment booking and cancellation concurrency
    protections.
-   [x] Verify queue check-in and status transitions.
-   [x] Review audit logging for important mutations.
-   [x] Confirm DTO validation and role permissions.
-   [x] Confirm patients cannot access other patients' private records.
-   [x] Configure CORS for the expected frontend origin.
-   [x] Validate required environment configuration.
-   [x] Ensure errors are understandable and consistent.

Avoid broad refactoring. Fix blockers and preserve working behavior.

### Step 3 --- Implement the two focused features

-   [x] Add minimal waitlist and offer entities.
-   [x] Add and test the database migration.
-   [x] Implement joining, viewing and leaving a waitlist.
-   [x] Implement time-limited offers after cancellation.
-   [x] Implement safe offer acceptance and decline.
-   [x] Test expired offers and concurrent acceptance.
-   [x] Calculate queue position and estimated waiting time.
-   [x] Test empty queue, active queue and insufficient history.
-   [x] Verify patient/staff authorization.

### Step 4 --- Backend freeze

-   [x] Clean install succeeds.
-   [x] Build succeeds.
-   [x] Lint succeeds or remaining warnings are documented.
-   [x] Relevant tests pass.
-   [x] Migrations apply to a clean local database.
-   [x] Swagger reflects the final endpoints.
-   [x] Every endpoint has a documented role and purpose.
-   [x] No external API key is required.
-   [x] Commit/tag the backend integration baseline.

------------------------------------------------------------------------

## 5. Final-term requirements from the course guide

The final-term project requires a Next.js frontend that consumes the
existing NestJS REST API. Every role must be able to perform its
permitted work through the browser, not through Swagger or Postman.

### Mandatory requirements

  -----------------------------------------------------------------------
  Requirement                         Expected implementation/evidence
  ----------------------------------- -----------------------------------
  Figma design first                  Colors, typography, spacing,
                                      reusable components, all role
                                      pages, desktop/mobile frames,
                                      loading/empty/error states

  UI implemented from Figma           Working pages follow the approved
                                      design

  Consistent responsive design        Shared layout and components,
                                      360px-to-desktop support

  Proper form validation              Client rules match backend DTOs;
                                      field errors and server `400`/`409`
                                      messages

  Proper hooks                        Appropriate built-in hooks and at
                                      least two custom hooks

  Rendering methods                   SSG, SSR, CSR and Suspense with
                                      justified choices

  Optimization                        `next/image`, `next/font`, dynamic
                                      imports, pagination, debounced
                                      search, caching and metadata

  UI for all APIs                     Every permitted endpoint accessible
                                      from the correct role's UI with
                                      loading, success, empty and error
                                      feedback
  -----------------------------------------------------------------------

### Bonus requirements

The team lead intends to handle the bonus work:

-   Zod schemas and inferred TypeScript types.
-   Docker multi-stage builds and Docker Compose.
-   HTTPS deployment.
-   Role-specific dashboards with real API data and at least two charts
    per role.
-   CI/CD pipeline.

These are optional in the course guide but will be attempted after core
functionality is complete.

------------------------------------------------------------------------

## 6. Team allocation after backend completion

There are four members including the team lead. Work will be distributed
only after the backend API contract is stable.

The three other members must receive substantial workstreams, not tiny
isolated tasks.

  -----------------------------------------------------------------------
  Member                              Main ownership
  ----------------------------------- -----------------------------------
  Team Lead (you)                     Overall integration, architecture,
                                      code review, coordination and all
                                      bonus requirements

  Member 2                            Figma design system and substantial
                                      frontend implementation

  Member 3                            Patient and doctor workflows, API
                                      integration and testing

  Member 4                            Receptionist and admin workflows,
                                      API integration and testing
  -----------------------------------------------------------------------

Finalize the page-by-page and endpoint-by-endpoint allocation after
reviewing each member's ability and the complete API mapping. Each
member should own implementation, testing and documentation for their
workstream.

### Team workflow

-   Agree on page and API ownership before parallel coding.
-   Share final DTOs, endpoint list and role permissions.
-   Pull the latest code before starting work.
-   Build and test before committing.
-   Review staged files before committing.
-   Never commit `.env`, API credentials or real patient data.
-   Use Trello only to record owner, task, status and evidence.

------------------------------------------------------------------------

## 7. Frontend page plan

Figma must be completed before frontend implementation.

  -----------------------------------------------------------------------
  Area                                Pages
  ----------------------------------- -----------------------------------
  Public                              Home, doctor directory, doctor
                                      details, login, registration

  Patient                             Dashboard, profile, appointments,
                                      booking, waitlist, live queue

  Receptionist                        Dashboard, patient lookup, walk-in
                                      registration, check-in, daily queue

  Doctor                              Dashboard, availability,
                                      appointments, live queue

  Admin                               Dashboard, users, doctors,
                                      departments, specializations, audit
                                      logs
  -----------------------------------------------------------------------

Frontend standards:

-   Shared design tokens and reusable components.
-   Responsive layouts from 360px to desktop.
-   Loading, empty, success and error states.
-   Role-protected pages and backend authorization.
-   Client validation aligned with backend DTOs.
-   Pagination and debounced search for large lists.
-   No cross-user caching of private patient data.
-   Every permitted API endpoint mapped to a page and UI action.

------------------------------------------------------------------------

## 8. Local backend setup

### Requirements

-   Node.js compatible with the project dependencies.
-   npm.
-   PostgreSQL.
-   Git.

Redis, BullMQ and SSL Wireless are not required for the current backend
milestone.

### Install dependencies

``` bash
npm ci
```

### Configure environment

Copy `.env.example` to `.env` and configure local database and JWT
values. Never commit `.env`.

Current example variables include (see `.env.example` for the full list,
including `CORS_ORIGINS`, `CANCELLATION_CUTOFF_HOURS`,
`HOSPITAL_TIME_ZONE` and `WAITLIST_OFFER_MINUTES`):

``` env
PORT=3000

DB_HOST=localhost
DB_PORT=5432
DB_USERNAME=postgres
DB_PASSWORD=your_local_password
DB_NAME=carequeue

JWT_SECRET=replace_with_a_long_random_secret_at_least_32_chars

SLOT_DURATION_MINUTES=30

ADMIN_FULL_NAME=System Administrator
ADMIN_EMAIL=admin@careflow.local
ADMIN_PASSWORD=use_a_strong_local_password
```

The appointment service also reads:

``` env
CANCELLATION_CUTOFF_HOURS=2
HOSPITAL_TIME_ZONE=Asia/Dhaka
```

Add these to local `.env` if they are not already included in
`.env.example`.

### Database and migrations

Create the local PostgreSQL database, then run:

``` bash
npm run build
npm run migration:show
npm run migration:run
npm run seed:admin
```

The supplied backend uses migrations and `synchronize: false`. Do not
use automatic schema synchronization as a replacement for migrations.

### Start API

``` bash
npm run start:dev
```

Default API URL:

``` text
http://localhost:3000
```

Swagger:

``` text
http://localhost:3000/docs
```

### Useful commands

  Command                      Purpose
  ---------------------------- -----------------------------
  `npm ci`                     Clean install from lockfile
  `npm run build`              Compile API
  `npm run lint`               Run Oxlint
  `npm run test`               Run unit tests
  `npm run test:watch`         Run tests in watch mode
  `npm run test:cov`           Run tests with coverage
  `npm run test:e2e`           Run end-to-end tests
  `npm run migration:show`     Show migration status
  `npm run migration:run`      Apply compiled migrations
  `npm run migration:revert`   Revert last migration
  `npm run seed:admin`         Create first admin account

------------------------------------------------------------------------

## 9. SMS integration --- postponed

SSL Wireless is the only SMS provider under consideration.

**No SMS API key, sender ID, SMS credits or provider integration is
needed for the current backend completion milestone.**

If SMS is added later:

-   Use SSL Wireless only.
-   Keep credentials in backend environment variables.
-   Never expose tokens in Next.js.
-   Keep SMS messages short and free of sensitive medical information.
-   Record failures safely.
-   Avoid duplicate notifications on retries.
-   Confirm current pricing, VAT, sender ID and API requirements
    directly with SSL Wireless.

The initial waitlist feature must work with in-app offers even when SMS
is not configured.

------------------------------------------------------------------------

## 10. Reliability and security rules

Important API status codes:

  Status   Meaning
  -------- -----------------------------------
  `400`    Invalid input or state transition
  `401`    Missing or invalid authentication
  `403`    Insufficient permission
  `404`    Resource not found
  `409`    Slot conflict or duplicate state
  `429`    Rate limit exceeded
  `500`    Unexpected server error
  `503`    Temporary service unavailability

Security rules:

-   Keep secrets out of Git and frontend bundles.
-   Enforce role-based access in the backend.
-   Restrict patient data to authorized users.
-   Do not log passwords, tokens or sensitive clinical data.
-   Preserve database transactions for critical scheduling operations.
-   Validate all DTOs on the server.
-   Configure CORS for known frontend origins.
-   Use HTTPS when deployed.

------------------------------------------------------------------------

## 11. Docker and deployment --- later work

Dockerization and deployment begin after the API and frontend are
stable.

Planned Compose services:

``` text
docker-compose.yml
  ├── web       Next.js frontend
  ├── api       NestJS REST API
  └── postgres  PostgreSQL database
```

Add Redis and a worker only if a demonstrated background-processing
requirement justifies them.

Docker requirements:

-   Multi-stage builds.
-   `.dockerignore`.
-   Non-root runtime users.
-   Health checks.
-   Persistent database volume.
-   Runtime secrets, not credentials baked into images.

Deployment requirements:

-   HTTPS.
-   Production environment secrets.
-   Deliberate database migrations.
-   Health monitoring and logs.
-   Backups.

------------------------------------------------------------------------

## 12. Definition of done

An endpoint is not complete merely because it returns `200`.

For each feature, verify:

1.  Business rules.
2.  Database migration.
3.  DTO validation.
4.  Authentication and role permissions.
5.  Success response.
6.  Invalid input response.
7.  Conflict and failure response.
8.  Automated tests.
9.  Swagger/API documentation.
10. Frontend page and evidence.

------------------------------------------------------------------------

## 13. Project principles

1.  Finish and stabilize the existing backend before expanding it.
2.  Keep CareFlow focused on outpatient appointments and patient flow.
3.  Deliver waitlist cancellation recovery and queue ETA without
    unnecessary infrastructure.
4.  Do not implement SSL Wireless or any API key now.
5.  Keep PostgreSQL as the source of truth.
6.  Use polling before adding a real-time transport layer.
7.  Do not add Redis/BullMQ unless a concrete need appears.
8.  Complete Figma before frontend coding.
9.  Map every permitted API endpoint to the frontend.
10. Give the other three members substantial end-to-end workstreams.
11. The team lead owns integration and bonus requirements.
12. Keep the application runnable after each development increment.
13. Document implemented, planned, tested and deployed features
    honestly.

------------------------------------------------------------------------

**CareFlow --- Better appointment recovery. Clearer patient flow. More
coordinated hospital visits.**
