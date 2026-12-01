// Standalone Alewei transcript parser, source revision 8f3f5ab.

// extension/src/lib/youtube-clipboard.ts
var TRANSCRIPT_CLOCK_PATTERN = "(?:[0-9]{1,2}:)?[0-9]{1,2}:[0-5][0-9]";
var CLIPBOARD_CLOCK = new RegExp(`^(${TRANSCRIPT_CLOCK_PATTERN})(?=[0-9])`, "u");
var SPOKEN_UNITS = [
  [["hour", "hours"], ["minute", "minutes"], ["second", "seconds"]],
  [["Stunde", "Stunden"], ["Minute", "Minuten"], ["Sekunde", "Sekunden"]]
];
function isClipboardChapter(line) {
  return /^(?:Chapter|Kapitel)[ \u00a0][0-9]+: /u.test(line);
}
function readClipboardCue(line) {
  const clock = CLIPBOARD_CLOCK.exec(line)?.[1];
  if (!clock) return null;
  const values = clock.split(":").map(Number);
  if (values.length === 2) values.unshift(0);
  for (const units of SPOKEN_UNITS) {
    const parts = [];
    for (const [index, unit] of units.entries()) {
      const value = values[index];
      if (value > 0) parts.push(`${value} ${unit[value === 1 ? 0 : 1]}`);
    }
    const label = parts.length ? parts.join(", ") : `0 ${units[2][1]}`;
    if (line.startsWith(label, clock.length)) {
      return { clock, text: line.slice(clock.length + label.length).trim() };
    }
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
  for (const rawLine of input.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (line === "") continue;
    if (startSeconds === null && line.startsWith("Video ID:") && line.slice(9).trim() !== videoId) {
      return null;
    }
    const match = TIMED_LINE.exec(line);
    const copied = match ? null : readClipboardCue(line);
    if (!match && !copied) {
      if (startSeconds !== null && !(clipboardCue && isClipboardChapter(line))) parts.push(line);
      continue;
    }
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
  preparePastedTranscript,
  readClipboardCue
};
