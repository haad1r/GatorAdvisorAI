@AGENTS.md

## UI work

- Read `docs/design/README.md` first. Reuse the components on `/preview` and the tokens in `app/globals.css`; don't add new colours or one-off styles.
- Before reporting a UI change as done, screenshot every screen it touches at 1280px and 375px, in light and dark (Playwright MCP, or a scratch Playwright script on the mock data). Check hierarchy, spacing, alignment, overflow and contrast against the design doc, fix what's off, and look again.
- Check the loading, empty and error states too, not just the filled one.
