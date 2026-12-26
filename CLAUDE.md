# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

A mobile-first Next.js app (App Router, TypeScript, Prisma + PostgreSQL) for soccer referees. `README.md` covers features, setup, environment variables and the API.

## Checks

Run the same checks as CI before opening a pull request:

```bash
npm run lint
npx tsc --noEmit
npm test
```

## Working rules

- Merging to `main` deploys to production.
- The repository is public: never commit secrets or personal data.
- Update `README.md` when behaviour changes.
- Role prompts for agents are in `.claude/skills/`. The backlog is in GitHub issues.
