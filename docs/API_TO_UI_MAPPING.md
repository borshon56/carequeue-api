# CareFlow API → UI Mapping (backend freeze, 2026-12-30)

65 endpoints. Every endpoint must be reachable from the Next.js UI for
its permitted role (sir's mandatory rule), except health checks which
are for Docker/deployment monitoring. Fill the Page column during Figma.

| Endpoint | Role | UI action |
|---|---|---|
| GET / | Public | Service info (footer/status) |
| GET /health/live, /health/ready | Public/monitoring | Deployment health |
| POST /auth/register | Public | Sign-up form |
| POST /auth/login | Public | Login form |
| GET /auth/me | Any logged-in | Top bar / profile |
| GET /auth/admin-check | Admin | Admin route guard check |
| GET/PATCH /users/me | Any logged-in | Profile page |
| GET /users | Admin | User table |
| POST /users/staff | Admin | Create doctor/receptionist form |
| PATCH /users/:id/role | Admin | Role change with confirm |
| PATCH /users/:id/deactivate | Admin | Deactivate with confirm |
| GET/PATCH /patients/me | Patient | Patient profile |
| GET /patients | Admin, Receptionist | Patient lookup table |
| GET /patients/:id | Admin, Receptionist, Doctor (own patients) | Patient detail |
| GET /doctors, GET /doctors/:id | Public | Doctor directory + detail |
| GET /doctors/me | Doctor | Doctor profile |
| GET /doctors/admin/:id | Admin | Doctor detail incl. inactive |
| POST/PATCH/DELETE /doctors/:id | Admin | Doctor management |
| POST /doctors/:id/reactivate | Admin | Reactivate doctor |
| POST/DELETE /doctors/:id/specializations/:specializationId | Admin | Assign/remove specialization |
| GET /departments, GET /departments/:id | Public | Department list/filter |
| POST/PATCH/DELETE /departments/:id | Admin | Department management |
| GET /specializations, GET /specializations/:id | Public | Specialization list/filter |
| POST/PATCH/DELETE /specializations/:id | Admin | Specialization management |
| GET /slots/available | Public | Booking slot picker |
| GET /slots/me | Doctor | My availability |
| GET /slots/doctor/:doctorId, GET /slots/:id | Admin, Doctor (own) | Slot management |
| POST /slots, POST /slots/generate | Admin, Doctor (own) | Create/generate slots |
| PATCH/DELETE /slots/:id | Admin, Doctor (own) | Edit/block/delete slot |
| POST /appointments | Patient, Receptionist | Book slot |
| GET /appointments/me | Patient | My appointments |
| GET /appointments | Admin, Receptionist, Doctor (own) | Appointment table |
| GET /appointments/:id | Patient/Doctor (own), Receptionist, Admin | Appointment detail |
| PATCH /appointments/:id/cancel | Patient (own, cut-off), Receptionist, Admin | Cancel → waitlist recovery |
| PATCH /appointments/:id/no-show | Receptionist, Admin | Mark no-show |
| POST /queue-tickets/walk-in | Receptionist, Admin | Walk-in registration |
| POST /queue-tickets/check-in | Receptionist, Admin | Check-in → token |
| GET /queue-tickets/daily | Doctor (own), Receptionist, Admin | Daily queue board + ETA |
| GET /queue-tickets/me | Patient | My queue + ETA (poll) |
| GET /queue-tickets/:id | Patient/Doctor (own), Receptionist, Admin | Ticket detail + ETA |
| PATCH /queue-tickets/:id/status | Doctor (own), Receptionist, Admin | Serve/complete |
| POST /waitlist | Patient | Join waitlist |
| GET /waitlist/me | Patient | My waitlist entries |
| DELETE /waitlist/:id | Patient | Leave waitlist |
| GET /waitlist/offers/me | Patient | My offers with countdown |
| POST /waitlist/offers/:id/accept | Patient | Accept offer → booked |
| POST /waitlist/offers/:id/decline | Patient | Decline → next patient |
| GET /waitlist | Receptionist, Admin | Waitlist board |
| GET /audit-logs | Admin | Audit history table |

Error contract for every form: `{ success, statusCode, code, message,
details?, path, requestId, timestamp }`. Show `message` in the form,
`details` beside fields when present.
