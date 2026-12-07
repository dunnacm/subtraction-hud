# Subtraction HUD

Subtraction HUD is a Flask-based math practice app built for fast keyboard-only subtraction drills, persistent history, and a dark HUD-style interface.

## Why this stack

I kept this as a Flask app instead of switching to Streamlit because the required UX is closer to a lightweight game interface than a dashboard:

- precise keyboard handling
- smoother per-problem and session timers
- clean control over separate exercise and statistics screens
- easier styling for the dark HUD layout

## Features

- Dark navy HUD-style interface with gold accents and geometric background textures
- Start screen, exercise screen, and end-of-session statistics screen
- Choose the range for A, with `1 <= A <= 1,000,000` and `0 <= B < A`
- Adaptive review using a persisted difficulty score
- Weak-problems-only mode based on saved history
- Per-problem timer and session timer
- Pause, restart, and early-finish support
- Borrowing practice: every non-leading column must borrow, including when B has fewer digits than A
- Immediate feedback and retries on the same problem in every mode; only a correct answer advances, and a time target warns without skipping
- First-try accuracy and streaks still reflect mistakes; response time includes retries
- Heat map for the original small-number range (A up to 20)
- Progress-over-time chart across saved sessions
- Personal best average-time tracking
- Local SQLite persistence by default
- Optional cloud persistence with PostgreSQL through `DATABASE_URL`

## Practice rules

Choose a fixed number of exercises (1–5,000) or a timed session (1–180 minutes).
When the session timer runs out, a correct answer to the current problem ends the session.
The optional per-problem time target is a warning, not a way to skip. A narrow range
can repeat problems once its distinct pairs have been exhausted.

In borrowing mode, subtract right to left. The ones digit of A must be smaller
than B's ones digit. In each middle column, account for the 1 already borrowed
by the column to its right: the adjusted digit of A must again be smaller than
B's digit. The leading column cannot borrow. Missing leading digits of B are zeros.

## File structure

```text
subtraction-hud/
|-- app.py
|-- Procfile
|-- README.md
|-- render.yaml
|-- requirements.txt
|-- static/
|   |-- app.js
|   `-- styles.css
`-- templates/
    `-- index.html
```

## Local setup

### 1. Create and activate a virtual environment

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
```

### 2. Install dependencies

```powershell
pip install -r requirements.txt
```

### 3. Run the app

```powershell
python app.py
```

Then open `http://127.0.0.1:5000`.

## Data persistence

### Local development

If you do nothing, the app stores data in:

```text
instance/subtraction_hud.db
```

### Cloud deployment

Set a `DATABASE_URL` environment variable and the app will use PostgreSQL instead of local SQLite.

Example:

```text
postgresql://USER:PASSWORD@HOST:5432/postgres
```

The app automatically normalizes that URL for SQLAlchemy.

## Recommended free deployment

For this Flask build, the best fit is:

- Koyeb free web service for the app
- Supabase free Postgres for persistent history

Why:

- Streamlit Community Cloud is free, but it is designed for Streamlit apps, not Flask apps.
- Koyeb officially supports Flask deployments and currently offers a free instance.
- Supabase currently offers a free plan with up to two free projects, which is enough for this app's saved history.

## Deploy to Koyeb

### 1. Push this project to GitHub

Create a GitHub repository and push the code.

### 2. Create a free Supabase project

In Supabase:

- create a new project
- open the project settings
- copy the Postgres connection string

### 3. Create a Koyeb web service

In Koyeb:

1. Click **Create Service**
2. Choose **Web Service**
3. Connect your GitHub repository
4. Use the repository branch you want to deploy
5. Keep the build method as **Buildpack**
6. Use the run command:

```text
gunicorn --bind 0.0.0.0:$PORT app:app
```

7. Choose the free instance size

### 4. Add environment variables

In Koyeb, add:

- `DATABASE_URL` = your Supabase Postgres URL

### 5. Deploy

Koyeb will install the requirements and launch the app. On first start, the tables are created automatically.

## Optional Render deployment

This repo also includes a `render.yaml` and a compatible `gunicorn` command if you prefer Render. I am not recommending it as the primary free path here because Koyeb is the cleaner current free fit for a small Flask app.

## Spaced repetition behavior

The adaptive mode stores a `difficulty_score` for each subtraction pair. That score increases when a problem is:

- answered incorrectly
- answered slowly

It decreases when a problem is answered correctly and quickly across consecutive attempts. That means strong facts gradually appear less often while weaker facts get pulled forward more aggressively.
