# Main Website API Handoff — Courses & Course Applications

**Verified:** 2026-11-19 against the current `logixmart_backend-dev` source, the running local backend (`http://localhost:5001`), and the deployed backend (`https://logixmart-backend.onrender.com`). This handoff is documentation only: no backend, admin panel, or website code was changed, and no private credentials are included.

---

## 1. Endpoint and authentication matrix

| Endpoint | Auth required? | Can the public website call it? |
|---|---|---|
| `GET /api/courses` | **Yes — admin Bearer JWT** (`authenticateAdmin`) | **No.** Returns `401` without a token. |
| `GET /api/courses/:id` | **Yes — admin Bearer JWT** (`authenticateAdmin`) | **No.** Returns `401` without a token. |
| `POST /api/courses/:courseId/applications` | **No — public**, rate-limited | **Yes** (once deployed). |
| `GET /api/public/courses` | **No — public** | **Yes** (once deployed). |
| `GET /api/public/courses/:id` | **No — public** | **Yes** (once deployed). |

**Explicit restriction:** course listing and details under `/api/courses` are admin-only. The public website must **never** be given an admin JWT or an admin login flow. If your integration plan only considers the three endpoints named in the task, website course listings cannot work — you must use the public read endpoints below.

**Public read endpoints — already implemented, not newly added here.** In the current backend source, `src/routes/publicCourses.routes.ts` is mounted at `/api/public/courses` in `src/routes/index.ts`. It reuses the existing `getCourses` / `getCourseById` controllers and `courseService`, so there is no duplicate model, service, or data, and it returns only the public-safe `Course` fields. This was implemented in a previously approved task; this document does not add or change endpoints. If your deployment plan excludes these routes, the required proposal remains exactly: `GET /api/public/courses` (paginated, `search`, `category`) and `GET /api/public/courses/:id` (positive integer ID), both anonymous, which is what is already in the source.

---

## 2. Frontend-safe configuration

| Setting | Value |
|---|---|
| Frontend env var | `VITE_API_URL` (already used by `reactwebapp-dev/src/api/axiosClient.ts`) |
| Local backend base URL | `http://localhost:5001` |
| Production backend base URL | `https://logixmart-backend.onrender.com` (currently commented in `reactwebapp-dev/.env`) — **course routes are not deployed there yet; see §7** |
| Include `/api` in `VITE_API_URL`? | **No.** `axiosClient` sets `baseURL: \`${VITE_API_URL}/api\``. Use the origin only, e.g. `VITE_API_URL=http://localhost:5001`; then `axiosClient.get('/courses')` would still be admin-only, while `axiosClient.get('/public/courses')` is the public route (when deployed). |
| Headers for public requests | `Content-Type: application/json` for JSON bodies (already set by `axiosClient`). **No `Authorization` header.** |
| Credentials / cookies | **Not required.** Do not set `withCredentials: true`; do not send or store admin tokens in the public website. |
| CORS | Backend reads `CORS_ORIGIN` (comma-separated). When unset it uses permissive defaults. Live checks: local and production both returned `Access-Control-Allow-Origin: *` for `Origin: http://localhost:5173` and `Origin: https://logixmart.com`; preflight `OPTIONS` returned `204` allowing `GET, HEAD, PUT, PATCH, POST, DELETE` and `Content-Type`. If production later sets `CORS_ORIGIN`, include `https://logixmart.com` and `https://www.logixmart.com` (plus the local dev origin when testing). |
| Rate-limit headers | Standard `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` are emitted. |

Never put `JWT_SECRET`, `ADMIN_PASSWORD`, `DATABASE_URL`, Supabase service-role/secret keys, or `RESEND_API_KEY` in frontend environment files. The public website only needs `VITE_API_URL`.

---

## 3. Course data structure

Exact `Course` fields returned by both the admin and public course endpoints (verified live):

```json
{
  "id": 7,
  "title": "MERN Stack Development",
  "category": "Full Stack Development",
  "icon": "Code",
  "description": "Become a professional Full Stack MERN Developer …",
  "qualifications": ["BCA", "MCA", "B.Tech (CSE)", "B.Sc Computer Science", "Equivalent Computer Science Degree"],
  "durations": {
    "45 Days": [
      {
        "title": "Week 01 - HTML, CSS & JavaScript Fundamentals",
        "topics": ["HTML5 Structure and Semantic Elements", "CSS3 Selectors, Flexbox and Grid", "…"]
      }
    ],
    "3 Months": [],
    "6 Months": []
  },
  "createdAt": "2026-11-19T09:12:00.000Z",
  "updatedAt": "2026-11-19T09:12:00.000Z"
}
```

- `id`: **number** (Int autoincrement). `title`, `category`, `icon`, `description`: strings. `qualifications`: `string[]`. `createdAt` / `updatedAt`: ISO-8601 strings.
- The `durations` values above are abbreviated for readability — the live record contained 6 modules under `45 Days`, 3 under `3 Months`, and 6 under `6 Months`. Every module has the exact shape `{ "title": string, "topics": string[] }` and every topic is a string. The field set shown is complete; no fields were omitted from the record shape.
- **Supported duration keys:** exactly `"45 Days"`, `"3 Months"`, `"6 Months"`. All three keys are always present; an empty array means that duration has no curriculum.
- **Which durations can be applied for:** the selected key must exist on that course **and** its module array must be non-empty, otherwise submission returns `400 This duration is not available for the selected course`. The website should therefore derive its duration options from `Object.keys(durations).filter(key => durations[key].length > 0)`.
- **Icon keys:** the backend stores any non-empty string. For consistent rendering use one of the admin panel's serializable keys: `Code`, `Smartphone`, `Briefcase`, `TrendingUp`, `GraduationCap`, `Laptop`, `Palette`, `Database`, `Cloud`, `Cpu`, `Globe`, `PenTool`, `Terminal`, `Sparkles`. Unknown strings are accepted but will fall back to a default icon in the admin panel.

---

## 4. Endpoint contracts

### 4.1 `GET /api/courses` — admin course list

- **Method / URL:** `GET /api/courses`
- **Auth:** admin Bearer JWT. **Headers:** `Authorization: Bearer <admin token>`.
- **Query:** `page` (default `1`), `limit` (default `10`, clamped to `1–100`), `search` (case-insensitive substring of `title`), `category` (exact match).
- **Body:** none.
- **Success `200`** (live, admin token):
```json
{
  "success": true,
  "data": [ { "id": 7, "title": "MERN Stack Development", "category": "Full Stack Development", "icon": "Code", "description": "…", "qualifications": ["…"], "durations": { "45 Days": [ ], "3 Months": [ ], "6 Months": [ ] }, "createdAt": "…", "updatedAt": "…" } ],
  "pagination": { "page": 1, "limit": 5, "total": 1, "totalPages": 1 }
}
```
- **Errors:** `400` invalid pagination input; `401` `{ "success": false, "message": "Access token is required" }` (or `"Invalid or expired token"`); `500` `{ "success": false, "message": "Internal Server Error" }`.

### 4.2 `GET /api/courses/:id` — admin course detail

- **Method / URL:** `GET /api/courses/7`
- **Auth:** admin Bearer JWT. `:id` must be a positive integer.
- **Query / body:** none.
- **Success `200`:** `{ "success": true, "data": { /* complete Course from §3, including all duration curricula */ } }`.
- **Errors:** `400` `{ "message": "Invalid course id" }`; `401` as above; `404` `{ "message": "Course not found" }`.

### 4.3 `GET /api/public/courses` — public course list (recommended for the website)

- **Method / URL:** `GET /api/public/courses`
- **Auth:** **none**. **Headers:** none required.
- **Query:** same as §4.1 — `page`, `limit`, `search`, `category`.
- **Body:** none.
- **Success `200`** (actual local response, no token, with `?page=1&limit=5`):
```json
{
  "success": true,
  "data": [ { "id": 7, "title": "MERN Stack Development", "category": "Full Stack Development", "icon": "Code", "description": "Become a professional Full Stack MERN Developer …", "qualifications": ["BCA", "MCA", "B.Tech (CSE)", "B.Sc Computer Science", "Equivalent Computer Science Degree"], "durations": { "45 Days": [ { "title": "Week 01 - HTML, CSS & JavaScript Fundamentals", "topics": ["HTML5 Structure and Semantic Elements", "CSS3 Selectors, Flexbox and Grid", "…"] } ], "3 Months": [], "6 Months": [] }, "createdAt": "…", "updatedAt": "…" } ],
  "pagination": { "page": 1, "limit": 5, "total": 1, "totalPages": 1 }
}
```
(Curriculum arrays abbreviated with `"…"` for readability; the live record contains all modules/topics.)
- **Errors:** `400` invalid pagination input; `500` internal error. There is no `401` on this route.

### 4.4 `GET /api/public/courses/:id` — public course detail (recommended)

- **Method / URL:** `GET /api/public/courses/7`
- **Auth:** **none**. `:id` must be a positive integer.
- **Success `200`:** `{ "success": true, "data": { /* complete Course from §3 with all curricula */ } }` — actual local response returned course `id: 7`, `title: "MERN Stack Development"` with all three duration arrays.
- **Errors (verified live):** `400` `{ "success": false, "message": "Invalid course id" }`; `404` `{ "success": false, "message": "Course not found" }`; `500` internal error.

> In development, error responses also include a `stack` string. Frontend code should read only `message`; production responses omit `stack`.

---

## 5. Application form integration

### `POST /api/courses/:courseId/applications`

- **Auth:** **none required** — public, rate-limited. **Headers:** `Content-Type: application/json`.
- **Course ID:** **must be passed in the URL** (`/api/courses/7/applications`). The controller explicitly overwrites any body `courseId` with `req.params.courseId`, and any body `course` name is ignored. The course title is derived from the database. The website should therefore use the numeric `id` returned by the public course list/detail.
- **Query:** none.

**Request body:**

| Field | Required | Rules |
|---|---|---|
| `applicantName` | Yes | Non-empty string |
| `email` | Yes | Valid email format (lowercased on storage) |
| `duration` | Yes | One of `45 Days`, `3 Months`, `6 Months` **and non-empty curriculum for that course** |
| `qualification` | Yes | Non-empty string |
| `phone` | No | 7–15 digits; may include `+`, spaces, `()`, `-`, `.` |
| `message` | No | String; blank becomes `null` |
| `course`, `courseId` | — | Ignored if sent; never trust a client-provided course name |

```json
{
  "applicantName": "Website Integration Check",
  "email": "website-check+1795089870405@example.com",
  "phone": "+919876543210",
  "duration": "45 Days",
  "qualification": "B.Tech",
  "message": "Interested in this course"
}
```

**Success `201`** (actual local response; the temporary test record was deleted afterwards):
```json
{
  "success": true,
  "message": "Application submitted successfully",
  "data": {
    "id": "cmwni5srg0007rka974zmz2vm",
    "courseId": 7,
    "applicantName": "Website Integration Check",
    "email": "website-check+1795089870405@example.com",
    "status": "PENDING",
    "createdAt": "2026-11-19T12:04:30.556Z"
  }
}
```
Initial status is always `PENDING`. Only the fields above are returned — no admin data.

**Validation / error responses** (all `{ "success": false, "message": … }`, all verified live except where noted):

| Status | Message | Cause |
|---|---|---|
| `400` | `Invalid course id` | URL ID is not a positive integer |
| `400` | `Applicant name is required` | Missing/empty name |
| `400` | `Email is required` | Missing/empty email |
| `400` | `Please provide a valid email address` | Malformed email |
| `400` | `Please provide a valid phone number` | Invalid optional phone |
| `400` | `Qualification is required` | Missing/empty qualification |
| `400` | `Duration is required` | Missing/empty duration |
| `400` | `Invalid duration. Allowed values: 45 Days, 3 Months, 6 Months` | Unsupported duration key |
| `400` | `This duration is not available for the selected course` | Key exists but its module array is empty |
| `404` | `Course not found` | URL course ID does not exist |
| `429` | `Too many course applications. Please try again later.` | Per-IP application rate limit exceeded |
| `429` | `Too many requests. Please slow down.` | Global API rate limit exceeded |
| `500` | `Internal Server Error` | Unexpected server error |

**Rate limits (source-verified):** dedicated course-application limiter is **50/hour/IP in development, 5/hour/IP in production** (1-hour window); global `/api` limiter is **1000/minute/IP in development, 120/minute/IP in production**. Surface the `429` message to the user rather than auto-retrying.

---

## 6. Local vs production verification (2026-11-19)

### Local backend — `http://localhost:5001`

| Request | Status | Observed result |
|---|---|---|
| `GET /api/courses` (no token) | **401** | `{ "success": false, "message": "Access token is required" }` |
| `GET /api/courses?page=1&limit=5` (admin token) | **200** | `success: true`, one course, `pagination: { page:1, limit:5, total:1, totalPages:1 }` |
| `GET /api/courses/7` (no token) | **401** | `Access token is required` |
| `GET /api/courses/7` (admin token) | **200** | Full course detail |
| `GET /api/courses/abc` (admin token) | **400** | `Invalid course id` |
| `GET /api/courses/999999` (admin token) | **404** | `Course not found` |
| `GET /api/public/courses?page=1&limit=5` (no token) | **200** | `success: true`, course data + pagination |
| `GET /api/public/courses/7` (no token) | **200** | Complete course, all duration curricula |
| `GET /api/public/courses/abc` / `/999999` (no token) | **400 / 404** | `Invalid course id` / `Course not found` |
| `POST /api/courses/7/applications` (no token, fake body `course`/`courseId`) | **201** | Stored `courseId: 7` from URL, `status: PENDING` |
| Application validation cases | **400 / 404** | Messages listed in §5 |
| Preflight `OPTIONS /api/courses/7/applications` from `http://localhost:5173` | **204** | CORS allows the website origin |

### Deployed production backend — `https://logixmart-backend.onrender.com`

| Request | Status | Observed result / interpretation |
|---|---|---|
| `GET /` | **200** | `{ "success": true, "message": "Logixmart Backend API is running" }` — service is up |
| `GET /api/health` | **200** | `{ "success": true, "status": "UP", "database": "connected", "timestamp": "…" }` |
| `GET /api/job-posts` | **200** | Older routes are deployed |
| `GET /api/courses` | **404** | `{ "success": false, "message": "Not Found - /api/courses" }` — **route absent from this deployment**, not an auth failure |
| `GET /api/courses/7` | **404** | `Not Found - /api/courses/7` — route absent |
| `POST /api/courses/7/applications` (invalid payload, no data written) | **404** | `Not Found - /api/courses/7/applications` — route absent |
| `GET /api/public/courses` | **404** | `Not Found - /api/public/courses` — route absent |
| `GET /api/public/courses/7` | **404** | `Not Found - /api/public/courses/7` — route absent |
| `OPTIONS` preflight to the application path | **204** | This is Express `cors()` middleware answering preflight for any path; it does **not** prove the route is deployed |
| CORS with `Origin: https://logixmart.com` | — | `Access-Control-Allow-Origin: *` |

**Conclusion:** production is an older build. All course/course-application routes exist and work locally but are **not deployed**. No public website request can currently use them against the production host. Note that the 404s are *not* auth responses — do not interpret them as JWT problems. The temporary application created locally was deleted; no test data was written to production.

---

## 7. Blockers and next steps for website integration

1. **Deploy the updated backend** to `https://logixmart-backend.onrender.com`. Until then every course/application URL returns `404` in production, including the public application form.
2. **Use `/api/public/courses` and `/api/public/courses/:id` for catalogue data.** The `/api/courses` pair is admin-only and must not be used from the public site or supplied with an admin token.
3. **Wire the form** at `reactwebapp-dev/src/pages/Courses/Components/CourseApplicationForm.tsx` to `POST ${VITE_API_URL}/api/courses/:courseId/applications`, with the selected course's numeric `id` in the URL and the payload from §5. Website changes are outside this task's scope.
4. **Duration options must come from course data** (non-empty arrays only), not from a hard-coded list, otherwise users can select an unavailable duration and receive `400`.
5. **Confirm production CORS** after deployment: if `CORS_ORIGIN` is set, it must include the website origins. Currently the deployed backend responds with `*`.
6. **Production rate limit is strict** (5 applications/hour/IP). Plan user-facing messaging accordingly.
