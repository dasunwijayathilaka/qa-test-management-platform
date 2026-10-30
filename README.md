# QA Test Management Platform

A full-stack QA Test Management Platform built with React, TypeScript, Node.js, Express and PostgreSQL. It helps QA teams manage projects, test cases, test executions, defects and quality metrics through a responsive dashboard.

**Portfolio Project 01 of 10**

## Application Screenshots

<p align="center">
  <strong>QA Dashboard</strong><br>
  <em>Live test coverage, pass rates, execution activity and defect metrics.</em>
</p>

<p align="center">
  <img src="docs/screenshots/dashboard.png"
       alt="QA Test Management Dashboard"
       width="100%">
</p>

<table>
  <tr>
    <td width="50%" align="center">
      <h3>Project Management</h3>
      <p>Organize projects and monitor test cases and open defects.</p>
      <img src="docs/screenshots/projects.png"
           alt="Project Management"
           width="100%">
    </td>
    <td width="50%" align="center">
      <h3>Defect Tracking</h3>
      <p>Track defect severity, status, assignees and linked test runs.</p>
      <img src="docs/screenshots/defects.png"
           alt="Defect Tracking"
           width="100%">
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <h3>User & Role Management</h3>
      <p>Manage users, account status and application roles.</p>
      <img src="docs/screenshots/users.png"
           alt="User and Role Management"
           width="85%">
    </td>
  </tr>
</table>

---

## 1. Project Overview

The QA Test Management Platform provides a centralized workspace for managing software testing activities.

Users can organize test cases by project, module and category, record test executions, report defects, link defects to failed executions and monitor QA progress through a dashboard.

The application includes authentication, role-based access control, server-side validation and database-backed persistence.

## 2. Features

### Authentication and Authorization
- Server-side session authentication.
- Password hashing using Node.js cryptography.
- HTTP-only session cookies.
- Role-based access control.
- Roles: `admin`, `qa_lead` and `tester`.
- Server-side authorization checks.

### Project Management
- Create, view, update and manage projects.
- Organize modules and categories.
- Search and paginate project-related records.

### Test Case Management
- Create, view and update test cases.
- Set test priority and test type.
- Define test steps.
- Archive and restore test cases.
- Apply deletion restrictions where historical records exist.

### Test Execution Management
- Record test execution results.
- Supported statuses: `pass`, `fail`, `blocked` and `not_run`.
- Maintain execution history.
- Link failed executions to related defects.

### Defect Management
- Create and manage defects.
- Generate project-specific defect keys, such as `SHOP-1`.
- Track defect severity and lifecycle status.
- Assign defects to users.
- Link defects to failed executions.
- Enforce same-project relationship rules.

### Dashboard and Reporting
- Test coverage metrics.
- Pass-rate metrics.
- Per-module breakdowns.
- Execution activity charts.
- Defect status and severity breakdowns.
- Recent execution information.

### User Interface
- Responsive React dashboard.
- Loading, empty and error states.
- Keyboard-accessible interface.
- Live data loaded from the backend API.

## 3. Technology Stack

| Area | Technologies |
| --- | --- |
| Frontend | React 19, TypeScript |
| Build Tool | Vite 8 |
| Backend | Node.js 24, Express 5, TypeScript |
| Database | PostgreSQL 16 |
| Database Client | `pg` |
| Validation | Zod |
| Testing | Vitest 5, Supertest 7 |
| Browser Verification | Playwright |
| Package Management | npm |

## 4. Project Architecture

```text
qa-test-management-platform/
│
├── client/                 # React frontend application
│   └── src/
│       ├── components/
│       ├── pages/
│       └── ...
│
├── server/                 # Express backend application
│   ├── config.ts
│   ├── db/
│   ├── lib/
│   ├── middleware/
│   ├── modules/
│   └── tests/
│
├── migrations/             # PostgreSQL database migrations
│
├── scripts/                # Development and verification scripts
│
├── docs/                   # Project documentation
│
├── .env.example            # Safe environment variable template
├── .gitignore
├── package.json
├── package-lock.json
├── tsconfig.json
├── vite.config.ts
└── README.md
```

### Application Architecture

- The frontend is a React single-page application.
- The backend exposes API endpoints through Express.
- PostgreSQL stores application data.
- Database migrations manage schema changes.
- In production, Express serves the compiled frontend.
- During development, Vite serves the frontend and proxies API requests.

## 5. Prerequisites

Install the following before running the application:

- Node.js `>= 20.19`
- npm
- PostgreSQL 16
- Git

The project was developed using Node.js 24 and PostgreSQL 16.

## 6. Installation and Setup

### Step 1: Clone the repository

```bash
git clone https://github.com/dasunwijayathilaka/qa-test-management-platform.git
cd qa-test-management-platform
```

### Step 2: Install dependencies

```bash
npm ci
```

### Step 3: Create the environment file

On Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

On macOS or Linux:

```bash
cp .env.example .env
```

### Step 4: Configure environment variables

Open `.env` and provide your own local PostgreSQL connection details and a strong session secret.

Do not share or commit your real `.env` file.

### Step 5: Create the PostgreSQL databases

Create the development database and a separate test database in your PostgreSQL instance.

Configure their connection strings in `.env`.

### Step 6: Run database migrations

```bash
npm run migrate
```

### Step 7: Seed synthetic demo data

```bash
npm run seed
```

The seed process requires `ADMIN_PASSWORD` to be configured in `.env`.

The seed script creates synthetic local demo accounts and sample QA data. The demo account email addresses are defined in the seed script.

## 7. Environment Configuration

The repository includes `.env.example` as a template.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL development database connection |
| `TEST_DATABASE_URL` | PostgreSQL test database connection |
| `SESSION_SECRET` | Secret used for session security; configure a strong value of at least 32 characters |
| `PORT` | Backend application port; default is `3001` |
| `APP_ORIGIN` | Allowed application origin for browser security checks |
| `NODE_ENV` | Application environment |
| `ADMIN_PASSWORD` | Password used by the local synthetic demo accounts |

### Important Environment Security Rules

- Keep `.env` local and private.
- Never commit real passwords, database URLs or session secrets.
- Use `.env.example` only for placeholder values.
- Never reuse local demo credentials in production.
- Use separate development and test databases.
- Generate strong, unique secrets for each environment.

## 8. Database Setup

The application uses PostgreSQL 16.

Database schema changes are maintained in the `migrations/` directory.

Run migrations using:

```bash
npm run migrate
```

The migration process applies schema changes in order and uses a PostgreSQL advisory lock.

### Database Integrity

The database includes integrity rules such as:

- Unique lower-cased user email addresses.
- Unique project keys.
- Unique defect keys within each project.
- Defect status and resolution consistency.
- Restrictions on invalid execution-defect relationships.
- Protection for records referenced by historical data.

## 9. Running the Application

### Development Mode

Start the backend:

```bash
npm run dev:server
```

Start the frontend in a separate terminal:

```bash
npm run dev:client
```

The development application uses the Vite frontend and Express API.

Default local endpoints:

- Frontend: `http://localhost:5171`
- Backend: `http://localhost:3001`

If a port is already in use, use the port reported by the development server.

### Production Build

Build the application:

```bash
npm run build
```

Start the compiled application:

```bash
npm start
```

The production server serves the compiled frontend and backend application.

## 10. Running Tests

Run the automated test suite:

```bash
npm test
```

The test suite uses Vitest and Supertest and requires a separately configured PostgreSQL test database.

**Important:** Tests may reset or modify the test database schema. Never configure `TEST_DATABASE_URL` to point to a database containing important or production data.

Additional test information and results are documented in:

- `docs/test-plan.md`
- `docs/test-cases.md`
- `docs/test-results.md`

## 11. API Documentation

API documentation is available in:

```text
docs/api.md
```

It contains endpoint information, request and response examples, status codes and error response formats.

Example error response structure:

```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Error description",
    "details": {}
  }
}
```

## 12. Security Considerations

Security is an important part of this project.

Implemented security measures include:

- Password hashing using Node.js cryptography.
- Database-backed sessions.
- Hashed session tokens.
- HTTP-only and SameSite cookies.
- CSRF protection using custom headers and Origin validation.
- Helmet security headers and Content Security Policy.
- CORS allowlist configuration.
- Zod-based input validation.
- Parameterized SQL queries.
- Server-side role and permission checks.
- Login rate limiting.
- Generic error responses with server-side logging.

### Security Best Practices

- Do not commit `.env` files.
- Do not expose passwords, tokens or private keys.
- Do not publish real database credentials.
- Keep dependencies updated.
- Review dependency security advisories.
- Use secure configuration for production deployments.

See `docs/security.md` for additional security documentation.

## 13. QA Test Results

Testing documentation is maintained separately in:

```text
docs/test-results.md
docs/test-cases.md
docs/test-plan.md
```

These documents contain test cases, execution results and verification details.

Application screenshots, where available, are stored in:

```text
docs/screenshots/
```

Refer to the documentation for the latest recorded test results.

## 14. Known Issues and Limitations

Known issues and current limitations are documented in:

```text
docs/known-issues.md
```

Review this document before using the application in a production environment.

## 15. Future Improvements

Potential future enhancements include:

- Test run management.
- Advanced test execution reporting.
- Fine-grained project membership.
- CSV and XLSX exports.
- Webhook notifications.
- Single Sign-On (SSO).
- Additional browser-based end-to-end tests.
- Advanced analytics and reporting.

## 16. License and Usage

This repository is a portfolio and learning project.

Check the repository's license information before redistributing or reusing the project.

---

**Project:** QA Test Management Platform
**Portfolio:** Project 01 of 10
**Developer:** Dasun Wijayathilaka
