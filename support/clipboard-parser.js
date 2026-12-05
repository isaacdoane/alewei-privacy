// Standalone Alewei transcript parser, based on extension revision 8f3f5ab.
// The website also handles copied labels separated from the clock by a space or line break.

// extension/src/lib/youtube-clipboard.ts
var TRANSCRIPT_CLOCK_PATTERN = "(?:[0-9]{1,2}:)?[0-9]{1,2}:[0-5][0-9]";
var CLIPBOARD_CLOCK = new RegExp(`^(${TRANSCRIPT_CLOCK_PATTERN})(?=[0-9 \t\u00a0\u202f]|$)`, "u");
var CLIPBOARD_SPACE = /^[ \t\u00a0\u202f]+/u;
var NONBREAKING_SPACE = /[\u00a0\u202f]/gu;
var ATTACHED_CAPTION = /^(?!\p{Ll})[\p{L}\p{N}]/u;
var SPOKEN_UNITS = [
  [["hour", "hours"], ["minute", "minutes"], ["second", "seconds"]],
  [["Stunde", "Stunden"], ["Minute", "Minuten"], ["Sekunde", "Sekunden"]]
];
var LINKED_TIMESTAMP_START = /^\[\d+:\d+(?::\d+)?\]\(/u;
var LINKED_TIMESTAMP = /^\[([0-9]{1,2}:[0-9]{2}(?::[0-9]{2})?)\]\(([^)\s]+)\)[ \t]+(.+)$/u;
var YOUTUBE_WATCH_LINK = /^https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})(?:&t=([0-9]{1,4})s?)?$/u;

function linkedTranscriptError(code, line) {
  return Object.assign(new Error(code), { code, line });
}

function normalizeLinkedTranscript(input, expectedVideoId = "") {
  const lines = input.split(/\r\n|[\n\r\u2028\u2029]/u);
  let videoId = "";
  let firstLinkedLine = -1;
  for (const [index, rawLine] of lines.entries()) {
    const line = rawLine.trim();
    if (!LINKED_TIMESTAMP_START.test(line)) continue;
    const match = LINKED_TIMESTAMP.exec(line);
    if (!match) throw linkedTranscriptError("invalid_linked_timestamp", index + 1);
    const [, label, url, caption] = match;
    const source = YOUTUBE_WATCH_LINK.exec(url);
    const units = label.split(":").map(Number);
    const seconds = units.reduce((total, unit) => total * 60 + unit, 0);
    if (!source?.[2] || Number(source[2]) !== seconds ||
        units.at(-1) >= 60 || (units.length === 3 && units[1] >= 60)) {
      throw linkedTranscriptError("invalid_linked_timestamp", index + 1);
    }
    if (seconds >= 6000) throw linkedTranscriptError("timestamp_out_of_range", index + 1);
    const currentVideoId = source[1];
    if ((expectedVideoId && currentVideoId !== expectedVideoId) || (videoId && currentVideoId !== videoId)) {
      throw linkedTranscriptError("mismatch", index + 1);
    }
    if (firstLinkedLine === -1) firstLinkedLine = index;
    videoId = currentVideoId;
    lines[index] = "[" + label + "] " + caption;
  }
  if (!videoId) return { text: input, videoId };

  // A Joplin note can carry the video in its Source line as well as in every cue.
  for (let index = 0; index < firstLinkedLine; index += 1) {
    const line = lines[index].trim();
    const explicit = /^Video ID:[ \t]*([A-Za-z0-9_-]{11})$/iu.exec(line)?.[1];
    const source = /^Source:[ \t]+(\S+)$/iu.exec(line)?.[1];
    const headerId = explicit ?? (source && YOUTUBE_WATCH_LINK.exec(source)?.[1]);
    if (headerId && headerId !== videoId) throw linkedTranscriptError("mismatch", index + 1);
  }
  return { text: lines.join("\n"), videoId };
}

function isClipboardChapter(line) {
  return /^(?:Chapter|Kapitel)[ \u00a0][0-9]+: /u.test(line);
}
function readClipboardCue(line, nextLine = "") {
  const clock = CLIPBOARD_CLOCK.exec(line)?.[1];
  if (!clock) return null;
  const afterClock = line.slice(clock.length);
  const consumesNextLine = afterClock === "";
  const hasSeparator = consumesNextLine || CLIPBOARD_SPACE.test(afterClock);
  const cueText = consumesNextLine ? nextLine : afterClock.replace(CLIPBOARD_SPACE, "");
  if (!/^[0-9]/u.test(cueText)) return null;
  const labelText = cueText.replace(NONBREAKING_SPACE, " ");
  const values = clock.split(":").map(Number);
  if (values.length === 2) values.unshift(0);
  const lastUnit = values.findLastIndex(value => value > 0);
  for (const units of SPOKEN_UNITS) {
    const parts = [];
    for (const [index, unit] of units.entries()) {
      const value = values[index];
      if (value > 0) parts.push(`${value} ${unit[value === 1 ? 0 : 1]}`);
    }
    const label = parts.length ? parts.join(", ") : `0 ${units[2][1]}`;
    if (!labelText.startsWith(label)) continue;
    const caption = cueText.slice(label.length);
    // A lowercase continuation can be part of a word such as "secondary".
    // Strip a separated label only when the glued caption starts at a clear boundary.
    if (hasSeparator) {
      if (!ATTACHED_CAPTION.test(caption)) continue;
      if (values[lastUnit] === 1) {
        const [singular, plural] = units[lastUnit];
        const longerLabel = label.slice(0, -singular.length) + plural;
        if (labelText.startsWith(longerLabel)) continue;
      }
    }
    return { clock, text: caption.trim(), consumesNextLine };
  }
  return null;
}

// extension/src/lib/util.ts
function formatTimestamp(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor(s % 3600 / 60);
  const seconds = s % 60;
  const pad = (n) => n.toString().padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

// extension/src/lib/prompt.ts
var LONG_VIDEO_THRESHOLD_SECONDS = 90 * 60;
var MAP_BLOCK_SECONDS = 30 * 60;
function formatTranscript(segments) {
  return segments.map((segment) => `[${formatTimestamp(segment.startSeconds)}] ${segment.text}`).join("\n");
}

// extension/src/lib/pasted-transcript.ts
var MAX_PASTED_TRANSCRIPT_CHARS = 3e5;
var TIMED_LINE = new RegExp(`^(?:\\[(${TRANSCRIPT_CLOCK_PATTERN})\\]|(${TRANSCRIPT_CLOCK_PATTERN}))(?=\\s|$)(?:\\s+(.*))?$`, "u");
function preparePastedTranscript(input, videoId) {
  if (input.length > MAX_PASTED_TRANSCRIPT_CHARS) return null;
  const segments = [];
  let startSeconds = null;
  let parts = [];
  let clipboardCue = false;
  function appendSegment() {
    if (startSeconds !== null && parts.length > 0) {
      segments.push({ startSeconds, text: parts.join(" ") });
    }
    parts = [];
  }
  const lines = input.split(/\r?\n/u);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (line === "") continue;
    if (startSeconds === null && line.startsWith("Video ID:") && line.slice(9).trim() !== videoId) {
      return null;
    }
    const match = TIMED_LINE.exec(line);
    const copied = readClipboardCue(line, lines[index + 1]?.trim());
    if (!match && !copied) {
      if (startSeconds !== null && !(clipboardCue && isClipboardChapter(line))) parts.push(line);
      continue;
    }
    if (copied?.consumesNextLine) index += 1;
    clipboardCue = copied !== null;
    const clock = copied?.clock ?? match?.[1] ?? match?.[2] ?? "";
    const units = clock.split(":").map(Number);
    if (units.length === 3 && (units[1] ?? 60) >= 60) return null;
    const seconds = units.reduce((total, unit) => total * 60 + unit, 0);
    if (seconds > 6e3 || startSeconds !== null && seconds < startSeconds) return null;
    appendSegment();
    startSeconds = seconds;
    const inlineText = copied?.text ?? match?.[3]?.trim();
    if (inlineText) parts.push(inlineText);
  }
  appendSegment();
  if ((segments[0]?.startSeconds ?? Infinity) > 120 || (segments.at(-1)?.startSeconds ?? 0) < 35 * 60) {
    return null;
  }
  const transcript = formatTranscript(segments);
  return transcript.length <= MAX_PASTED_TRANSCRIPT_CHARS ? transcript : null;
}
export {
  MAX_PASTED_TRANSCRIPT_CHARS,
  TRANSCRIPT_CLOCK_PATTERN,
  isClipboardChapter,
  normalizeLinkedTranscript,
  preparePastedTranscript,
  readClipboardCue
};
