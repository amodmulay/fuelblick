# Task: Implement a lightweight project knowledge base and code-reading policy for Fuelblick

You are working in the Fuelblick repository.

## Objective

Improve how Claude Code understands and navigates the project.

Currently, `CLAUDE.md` contains project instructions, architecture details, security rules, deployment information and working preferences.

I want to establish a lightweight, maintainable project knowledge base that:

1. Reduces unnecessary source-code reading.
2. Prevents repeated investigation of already documented architecture.
3. Makes important technical decisions discoverable.
4. Loads relevant instructions based on the files being modified.
5. Protects sensitive and irrelevant files through Claude Code permissions.
6. Keeps documentation aligned with the actual implementation.

Do not introduce a vector database, RAG, external documentation platform or additional infrastructure.

## Phase 1: Inspect existing documentation

Read:
- `CLAUDE.md`
- `docs/PLAN.md`
- Existing documentation under `docs/`, if present.
- `.claude/` configuration, if present.

Inspect the repository structure sufficiently to understand the existing documentation and configuration.

Do not scan the entire source codebase unnecessarily.

Identify existing documentation that can be reused rather than duplicated.

## Phase 2: Establish documentation structure

Create or update the following structure:

```text
CLAUDE.md
.claude/
  settings.json
  rules/
    frontend.md
    backend.md
    security.md
docs/
  ARCHITECTURE.md
  DECISIONS.md
  DEPLOYMENT.md
  PLAN.md
```

### CLAUDE.md

Keep this as the main entry point and operating manual.

It should contain:
- Project overview.
- Technology stack and design principles.
- Working preferences.
- Codebase reading policy.
- Critical architectural constraints.
- Non-negotiable security and API rules.
- Commands.
- Links to relevant documentation.

Avoid duplicating detailed architecture or deployment documentation.

### docs/ARCHITECTURE.md

Document the actual architecture, including:
- Frontend structure and responsibilities.
- API architecture.
- Tankerkönig integration.
- Upstream token management and rate limiting.
- Shared Supabase caching.
- Client-side caching and price history.
- Analytics architecture.
- PWA and service worker behaviour.

Document actual implementation, not assumptions.

Where useful, include simple Mermaid diagrams.

### docs/DECISIONS.md

Create an Architecture Decision Record (ADR) collection.

Document existing important decisions, including:
- Why the backend acts as the only Tankerkönig integration point.
- Why upstream calls are globally rate-limited.
- Why grid snapping and shared caching are used.
- Why stale data is served when upstream requests are unavailable.
- Why API responses are not runtime-cached by the service worker.

Distinguish confirmed historical decisions from newly inferred explanations. Never invent historical reasoning.

Use a consistent format:

- Decision
- Context
- Rationale
- Consequences
- Status

Future significant architectural decisions should be added here.

### docs/DEPLOYMENT.md

Move operational deployment details out of CLAUDE.md.

Document:
- Vercel deployment.
- Preview and production commands.
- Supabase configuration.
- Migration procedures.
- Required environment variable NAMES (never values).
- Local development options.

Never expose credentials, API keys, passwords or connection strings.

### docs/PLAN.md

Preserve the existing roadmap. Do not overwrite or unnecessarily restructure it.

## Phase 3: Implement path-specific Claude rules

Create:

`.claude/rules/frontend.md`

Apply to `src/**/*` and document:
- Existing React and TypeScript conventions.
- Component reuse.
- State-management principles.
- Theme and styling conventions.
- PWA considerations.

`.claude/rules/backend.md`

Apply to `api/**/*` and document:
- Vercel function conventions.
- API boundaries.
- Shared upstream token management.
- Cache behaviour.
- Error handling.

`.claude/rules/security.md`

Document:
- API key protection.
- Environment variable restrictions.
- Tankerkönig rate limits.
- Analytics privacy requirements.
- No secrets in logs or client bundles.

Use Claude Code path-specific rule frontmatter where appropriate.

Avoid duplicating the complete contents of CLAUDE.md.

## Phase 4: Implement code-reading policy

Add this policy to CLAUDE.md:

### Codebase Reading Policy

- Start with CLAUDE.md and relevant documentation.
- Identify the specific files involved in the requested change.
- Read only relevant entry points, implementations and direct dependencies.
- Do not scan the entire repository or recursively read directories unless necessary.
- Do not reread documented implementations when their behaviour is unchanged.
- Prefer existing documentation, types, interfaces and symbol references.
- Do not inspect unrelated frontend, backend or infrastructure code.
- If documentation is insufficient or potentially outdated, inspect the relevant source code rather than making assumptions.
- Update documentation when architectural decisions or implementation behaviour change.

Before implementation, identify the files you expect to inspect and why. Skip this explanation for straightforward tasks.

Minimize context consumption without compromising correctness.

## Phase 5: Configure Claude Code permissions

Create or update `.claude/settings.json`.

Use deny permissions for:
- `.env` and `.env.*`
- Secrets directories, if present.
- `node_modules/`
- Generated build directories such as `dist/` and `build/`.

Preserve existing permission settings.

Do not block source code, configuration files or documentation required for development.

Do not assume permission rules are a complete filesystem security boundary.

Never read environment files while implementing this task.

## Phase 6: TypeScript navigation

Check whether the official TypeScript LSP plugin is already configured.

If not, document the recommended installation command:

`/plugin install typescript-lsp@claude-plugins-official`

Do not automatically install plugins or change user-level Claude configuration.

## Phase 7: Documentation maintenance

Add a short instruction to CLAUDE.md:

Whenever a change affects architecture, API contracts, security, caching or operational behaviour, update the corresponding documentation.

Do not update documentation for trivial UI changes unless they introduce a relevant convention or architectural change.

Keep documentation concise and factual.

## Phase 8: Validation

1. Check all documentation links and file references.
2. Validate Claude Code settings JSON.
3. Check path-specific rule frontmatter.
4. Verify that no secrets or credentials have been introduced.
5. Check that existing PLAN.md content is preserved.
6. Run `npm run build` once.
7. Do not perform unrelated refactoring.

## Deliverables

At completion, provide:

1. Files created and modified.
2. Summary of the new documentation structure.
3. Permissions configured and what they protect.
4. Any existing architectural details that could not be verified.
5. Build result.
6. Any recommended manual setup steps.

## Important constraints

- Do not modify application functionality.
- Do not change the existing technology stack.
- Do not introduce dependencies.
- Do not invent architectural facts.
- Do not expose or inspect environment secrets.
- Keep the solution lightweight.
- Prefer reusing existing documentation over creating duplicate information.

The objective is a self-documenting repository where Claude can understand the system quickly, navigate directly to relevant code and avoid repeatedly investigating established architectural decisions.