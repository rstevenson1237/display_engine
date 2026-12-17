// Release notes from CHANGELOG.md (docs/design/E17-packaging.md section 2.3): the section for one version.

/** The text under `## <version>` up to the next `## ` heading, trimmed. Throws when the version has no section. */
export function notesFor(changelog: string, version: string): string {
  const lines = changelog.split('\n');
  const start = lines.findIndex((l) => new RegExp(`^## \\[?v?${version.replace(/\./g, '\\.')}\\]?(\\s|$)`).test(l));
  if (start < 0) throw new Error(`CHANGELOG.md has no section "## ${version}": add one before releasing`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith('## '));
  const body = (end < 0 ? rest : rest.slice(0, end)).join('\n').trim();
  if (body === '') throw new Error(`CHANGELOG.md's section for ${version} is empty`);
  return body;
}
