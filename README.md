# AI Job Finder

A comprehensive Node.js application that combines LinkedIn automation and resume processing capabilities to help you find and manage job opportunities.

## Features

### LinkedIn Automation
- Automated LinkedIn login
- Search for people by company and role
- Automatically send connection requests
- RESTful API endpoint

### Job Management
- Store and manage job applications
- Track resume versions for each job
- Full CRUD operations for job records
- SQLite database with Knex.js

## Prerequisites

- Node.js (v14 or higher)
- npm or yarn
- LinkedIn account credentials (for LinkedIn automation features)

## Installation

1. Clone the repository:
```bash
git clone <repository-url>
cd ai-job-finder
```

2. Install dependencies:
```bash
npm install
```

3. Set up environment variables:
Create a `.env` file in the root directory:
```env
LINKEDIN_EMAIL=your-email@example.com
LINKEDIN_PASSWORD=your-password
PORT=3000
HEADLESS=true
SLOW_MO=50
CHROME_PATH=/Applications/Google Chrome.app/Contents/MacOS/Google Chrome
```

4. Run database migrations:
```bash
npm run migrate
```

## Usage

### Start the Server

```bash
npm start
```

For development with auto-reload:
```bash
npm run dev
```

The server will run on `http://localhost:3000` (or the port specified in `.env`)

## API Endpoints

### LinkedIn Automation

#### POST `/add-connections`

Adds LinkedIn connections for a specific company and role.

**Request Body:**
```json
{
  "companyName": "Google",
  "role": "Software Engineer",
  "count": 5
}
```

**Response:**
```json
{
  "success": true,
  "message": "Successfully processed 5 connections",
  "added": 5,
  "errors": []
}
```

**Example using curl:**
```bash
curl -X POST http://localhost:3000/add-connections \
  -H "Content-Type: application/json" \
  -d '{
    "companyName": "Google",
    "role": "Software Engineer",
    "count": 5
  }'
```

### Job Management

#### POST `/jobs`

Create a new job record.

**Request Body:**
```json
{
  "resumeHtml": "<html>...</html>",
  "fileName": "resume.pdf",
  "jobTitle": "Software Engineer",
  "companyName": "Tech Corp",
  "jobLocation": "San Francisco, CA",
  "jobLink": "https://example.com/job"
}
```

**Response:**
```json
{
  "id": 1,
  "resumeHtml": "<html>...</html>",
  "fileName": "resume.pdf",
  "jobTitle": "Software Engineer",
  "companyName": "Tech Corp",
  "jobLocation": "San Francisco, CA",
  "jobLink": "https://example.com/job",
  "created_at": "2024-01-01T00:00:00.000Z",
  "updated_at": "2024-01-01T00:00:00.000Z"
}
```

#### GET `/jobs`

Get all jobs.

**Response:**
```json
[
  {
    "id": 1,
    "resumeHtml": "<html>...</html>",
    "fileName": "resume.pdf",
    "jobTitle": "Software Engineer",
    "companyName": "Tech Corp",
    "jobLocation": "San Francisco, CA",
    "jobLink": "https://example.com/job",
    "created_at": "2024-01-01T00:00:00.000Z",
    "updated_at": "2024-01-01T00:00:00.000Z"
  }
]
```

#### GET `/jobs/:id`

Get a single job by ID.

**Response:**
```json
{
  "id": 1,
  "resumeHtml": "<html>...</html>",
  "fileName": "resume.pdf",
  "jobTitle": "Software Engineer",
  "companyName": "Tech Corp",
  "jobLocation": "San Francisco, CA",
  "jobLink": "https://example.com/job",
  "created_at": "2024-01-01T00:00:00.000Z",
  "updated_at": "2024-01-01T00:00:00.000Z"
}
```

#### PUT `/jobs/:id`

Update a job record. All fields are optional.

**Request Body:**
```json
{
  "jobTitle": "Senior Software Engineer",
  "jobLocation": "New York, NY"
}
```

#### DELETE `/jobs/:id`

Delete a job record.

**Response:** 204 No Content

### Health Check

#### GET `/health`

Health check endpoint.

**Response:**
```json
{
  "status": "ok"
}
```

## Database

The application uses SQLite3 with Knex.js. The database file (`dev.sqlite3`) will be created automatically when you run migrations.

### Job Schema
- `id` (integer, primary key, auto-increment)
- `resumeHtml` (text, required)
- `fileName` (string, required)
- `jobTitle` (string, required)
- `companyName` (string, required)
- `jobLocation` (string, required)
- `jobLink` (string, optional)
- `created_at` (timestamp)
- `updated_at` (timestamp)

### Database Commands

Run migrations:
```bash
npm run migrate
```

Rollback last migration:
```bash
npm run migrate:rollback
```

Create a new migration:
```bash
npm run migrate:make migration_name
```

## Important Notes

⚠️ **Warning**: The LinkedIn automation feature automates LinkedIn interactions. Please be aware of:

1. **LinkedIn's Terms of Service**: Automated tools may violate LinkedIn's terms. Use at your own risk.
2. **Rate Limiting**: LinkedIn may rate limit or temporarily block accounts that send too many connection requests.
3. **Security**: Never commit your `.env` file with real credentials to version control.
4. **Two-Factor Authentication**: If your account has 2FA enabled, you may need to handle that separately.
5. **Account Safety**: Excessive automation may result in account restrictions or bans.

## Troubleshooting

### LinkedIn Automation Issues

- **Login fails**: Check your credentials and ensure 2FA is not blocking the login
- **No results found**: Verify the company name and role are spelled correctly
- **Connection requests not sending**: LinkedIn may have changed their UI structure - the selectors may need updating
- **Rate limiting**: Wait between runs and reduce the `count` parameter

### Database Issues

- **Migration errors**: Ensure SQLite3 is properly installed
- **Database not found**: Run `npm run migrate` to create the database and tables

## Scripts

- `npm start` - Start the server
- `npm run dev` - Start the server with nodemon (auto-reload)
- `npm run debug` - Start the server with Node.js inspector
- `npm run debug-brk` - Start the server with Node.js inspector (break on start)
- `npm run migrate` - Run database migrations
- `npm run migrate:rollback` - Rollback last migration
- `npm run migrate:make` - Create a new migration

## License

ISC

