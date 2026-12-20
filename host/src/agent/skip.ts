// "[skip]": the marker a turn nobody asked for answers with to stay silent: a
// host-initiated turn of the assistant's, or a schedule a Pal set itself.
const SKIP = /^\s*\[skip\]\s*$/i;

/** The words without the "[skip]" paragraphs. */
export function stripSkip(text: string): string {
  return text
    .split(/\n{2,}/)
    .filter((p) => !SKIP.test(p))
    .join("\n\n")
    .trim();
}
