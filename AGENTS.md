# Coding Instructions

## Performance Regression Requirements

- MUST read and follow [PERFORMANCE.md](./PERFORMANCE.md) before changing rendering, lighting, models, effects, loading, combat, or workshop transitions.
- Treat its requirements as mandatory regression constraints, not optional suggestions. Do not remove existing warmup, caching, batching, or light-lifetime protections without explicit user approval and regression verification.


## Tool Usage and Context Management

- ALWAYS limit the output of terminal commands using `head.exe`.
- NEVER execute an unrestricted search, file read, directory listing, or other command that may produce large output.
- For read-only commands, use the following pattern:
  `command 2>&1 | head.exe -n 250 | head.exe -c 32000`
- Prefer terminal commands over built-in search and file-reading tools when their output cannot be limited.
- NEVER use unrestricted built-in `grep` or `read_file` tools.
- Read large files in small, targeted chunks.
- Search for specific identifiers instead of broad regular expressions.
- Restrict searches to relevant files and directories.
- Exclude generated files, dependencies, binary assets, and minified code from searches.
- If output is truncated, narrow the search or request the next chunk.
- NEVER increase or bypass output limits.
- Do not repeatedly read unchanged files.
- For tests, builds, installations, and commands that modify files, capture output to a temporary file first, preserve the exit code, and inspect the output using `head.exe`. Never terminate these commands prematurely by piping them directly into `head.exe`.

### Command Examples

- Search: `rg -n "pattern" 2>&1 | head.exe -n 100 | head.exe -c 32000`
- List files: `rg --files | head.exe -n 200 | head.exe -c 32000`
- Read a file: `Get-Content file.js | head.exe -n 250 | head.exe -c 32000`
- Read a specific range: `Get-Content file.js | Select-Object -Skip 250 -First 250 | head.exe -c 32000`
- Inspect changes: `git diff | head.exe -n 250 | head.exe -c 32000`

## Project Layout

- Keep runtime JavaScript grouped by domain under neon-arena/src/, CSS in neon-arena/styles/, and third-party libraries in neon-arena/vendor/.
- Preserve the script order in index.html and machine-stand.html. New scripts belong in the relevant domain and must be wired into the appropriate entrypoint. See README.md.

- Before committing or publishing changes under neon-arena/memes/, run `node neon-arena/tools/indexMemes.cjs` from the repository root and include the updated catalog.json together with new JPEGs. Local Python HTTP directory indexes are discovered automatically; static hosting requires the generated catalog.

## Code Modification

- Make minimal changes to existing code.
- Read the relevant file section before editing it.
- Fix only the reported problem.
- Never delete or recreate a file to fix a bug.
- Prefer targeted edits over full file rewrites.
- Preserve existing functionality and design.
- Follow SOLID principles.
- Do not create files longer than 250 lines.
- Do not refactor unrelated code solely to satisfy the file length limit.

## Validation

- Validate syntax after editing.
- Check that all HTML tags are properly closed.
- Run available tests before reporting success.
- Verify actual command exit codes before reporting success.
- If the same fix fails twice, stop and explain why.

## Communication

- Keep responses concise.
- Do not explain obvious implementation details.
- Never report success without validation.
