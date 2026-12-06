// A server component (no directive) placed inside a client dialog by
// ServerIslands (#4100). The prop is not named `text`: Mojolicious reads a
// `text` render argument as "render this plain text", so the Mojolicious
// integration's child render would drop the element.
export function ServerIslandsNote({ summary }: { summary: string }) {
  return <p className="island-dialog-note">{summary}</p>
}
