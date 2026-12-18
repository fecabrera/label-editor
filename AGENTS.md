<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Repository instructions

- Use Next.js App Router with React and TypeScript. Keep browser-only features in client components.
- Use the installed shadcn/ui components and default theme tokens. Use Outfit for app typography and Lucide for icons. Use Tailwind utilities for layout and canvas interactions, and avoid custom component themes.
- Keep image data local to the browser. Store label coordinates in the original image's pixels.
- Keep user-facing interface text and user guides in Spanish (es-CL). Preserve the language of user-entered labels and the project manifest keys.
- Preserve compatibility with saved project.json files when changing the project format.
- Maintain user guides in docs/<feature>/ and technical specifications in specs/<feature>/. Update the indices in docs/README.md and specs/README.md whenever adding a feature.
- Run npm run lint, npx tsc --noEmit, and npm run build before handing off changes.

## Writing guidelines

Use plain language. Write short, direct sentences in active voice. Use one term for each concept and define unfamiliar terms. Be concise and pragmatic. Avoid praise, filler, promotional language, and suggestions unrelated to the task.
