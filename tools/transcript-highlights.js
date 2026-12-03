import {
  MAX_PASTED_TRANSCRIPT_CHARS,
  readClipboardCue,
  TRANSCRIPT_CLOCK_PATTERN,
} from '../support/clipboard-parser.js';

const MAX_VIDEO_SECONDS = 100 * 60;
const MAX_HIGHLIGHTS = 5;
const MAX_QUOTE_CHARS = 540;
const MAX_CUE_SPAN_SECONDS = 18;
const MAX_CUES_PER_QUOTE = 5;
const TIMED_LINE = new RegExp(
  `^(?:\\[(${TRANSCRIPT_CLOCK_PATTERN})\\]|(${TRANSCRIPT_CLOCK_PATTERN}))(?=\\s|$)(?:\\s+(.*))?$`,
  'u',
);
const CLOCK_LIKE = /^\[?\d+:\d/u;
const CLIPBOARD_CHAPTER = /^(?:Chapter|Kapitel)[ \u00a0]\d+: /u;
const STAGE_DIRECTION = /^\[[^\]\n]+\]$/u;
const QUESTION = /\?[”’»“«"')\]]*$/u;
const COMPLETE_SENTENCE = /[.!?…][”’»“«"')\]]*$/u;
const SENTENCE_BOUNDARY = /[.!?…][”’»“«"')\]]*(?=\s|$)/gu;
const WORD = /[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu;
const STOPWORD = new Set((
  'after again also and are because been being but can could does for from had has have here how into just like more most not now one only our out over said see she some than that the their them then there these they this those through too very was were what when where which who will with would you your get got going kind know little mean much really right say sort speaker sometimes something think thing things ' +
  'aber alle auch auf aus beim bin bis das dass dem den der des die dir doch dort durch eine einen einer eines euch für ganz gibt haben hat hier immer ist kann kein man mehr mich mit muss nach nicht noch nur oder ohne seine sehr sich sie sind über und uns vom von vor war waren was weil wenn wer wie wird wir wo zum zur eigentlich glaube halt irgendwie machen quasi sachen sozusagen wirklich'
).split(' '));
const INTRO_OR_OUTRO = /^(?:hi (?:everyone|there)|welcome back|thanks for watching|please subscribe|this video is (?:licensed|published under)|hallo zusammen|herzlich willkommen|danke fürs zuschauen|abonniert|dieses video (?:steht unter|ist (?:übrigens )?ein cc-clip))/iu;

function transcriptError(code, line) {
  return Object.assign(new Error(code), line === undefined ? { code } : { code, line });
}

function parseTranscript(input) {
  if (typeof input !== 'string') throw transcriptError('invalid_input');
  if (input.length > MAX_PASTED_TRANSCRIPT_CHARS) throw transcriptError('input_too_long');
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/u.test(input)) {
    throw transcriptError('invalid_input');
  }

  const cues = [];
  let cue;
  const lines = input.split(/\r\n|[\n\r\u2028\u2029]/u);
  for (const [index, rawLine] of lines.entries()) {
    const line = rawLine.trim();
    const lineNumber = index + 1;
    if (line === '') continue;

    const written = TIMED_LINE.exec(line);
    const copied = written ? null : readClipboardCue(line);
    if (!written && !copied) {
      if (CLOCK_LIKE.test(line)) {
        if (/^\[?[1-9]\d{2,}:[0-5]\d(?:\]|\s|$)/u.test(line)) throw transcriptError('timestamp_out_of_range', lineNumber);
        throw transcriptError('invalid_timestamp', lineNumber);
      }
      if (!cue) continue;
      if (!(cue.copied && CLIPBOARD_CHAPTER.test(line))) cue.parts.push(line);
      continue;
    }

    const clock = copied?.clock ?? written?.[1] ?? written?.[2];
    const units = clock.split(':').map(Number);
    if (units.length === 3 && units[1] >= 60) throw transcriptError('invalid_timestamp', lineNumber);
    const seconds = units.reduce((total, unit) => total * 60 + unit, 0);
    if (seconds >= MAX_VIDEO_SECONDS) throw transcriptError('timestamp_out_of_range', lineNumber);
    if (cue && seconds < cue.seconds) throw transcriptError('descending_timestamps', lineNumber);

    const text = (copied?.text ?? written?.[3] ?? '').trim();
    cue = { seconds, parts: text ? [text] : [], copied: copied !== null, line: lineNumber };
    cues.push(cue);
  }
  if (!cues.length) throw transcriptError('missing_timestamps');

  const spoken = [];
  for (const entry of cues) {
    const text = entry.parts.join(' ');
    if (!text) throw transcriptError('missing_cue_text', entry.line);
    if (!STAGE_DIRECTION.test(text) && /\p{L}/u.test(text)) spoken.push({ seconds: entry.seconds, text });
  }
  if (!spoken.length) throw transcriptError('no_spoken_text');
  return spoken;
}

function candidateQuotes(cues) {
  const candidates = [];
  const knownText = new Set();
  for (let index = 0; index < cues.length; index += 1) {
    const seconds = cues[index].seconds;
    let text = cues[index].text;
    let end = index;
    while (text.length <= MAX_QUOTE_CHARS && !COMPLETE_SENTENCE.test(text) && end + 1 < cues.length) {
      const next = cues[end + 1];
      if (end - index + 1 >= MAX_CUES_PER_QUOTE || next.seconds - seconds > MAX_CUE_SPAN_SECONDS ||
          text.length + 1 + next.text.length > MAX_QUOTE_CHARS) break;
      text += ` ${next.text}`;
      end += 1;
    }
    index = end;

    if (text.length > MAX_QUOTE_CHARS) {
      const prefix = text.slice(0, MAX_QUOTE_CHARS + 1);
      let sentenceEnd = 0;
      for (const boundary of prefix.matchAll(SENTENCE_BOUNDARY)) {
        const offset = boundary.index + boundary[0].length;
        if (offset > MAX_QUOTE_CHARS) break;
        sentenceEnd = offset;
      }
      if (sentenceEnd === 0) continue;
      text = text.slice(0, sentenceEnd);
    }
    const signature = text.normalize('NFC').toLowerCase().replace(/\s+/gu, ' ');
    if (knownText.has(signature)) continue;
    knownText.add(signature);
    const words = text.match(WORD) ?? [];
    const terms = new Set(words.map(word => word.normalize('NFC').toLowerCase())
      .filter(word => word.length > 2 && !STOPWORD.has(word)));
    candidates.push({ seconds, text, terms, wordCount: words.length });
  }
  if (!candidates.length) throw transcriptError('no_selectable_quote');
  return candidates;
}

/**
 * Returns up to five chronologically ordered verbatim excerpts. Spaces join
 * caption lines. The source, not a browser or model, supplies every word.
 * Treat excerpt strings as untrusted text when displaying or exporting them.
 * Invalid transcripts throw an Error with a stable `code` and, where useful,
 * a one-based `line`. The extractor accepts public short clips and excerpts.
 * It cannot verify the video's duration or identity without a network request.
 */
export function extractTranscriptHighlights(input) {
  const quotes = candidateQuotes(parseTranscript(input));
  const content = quotes.filter(quote => !INTRO_OR_OUTRO.test(quote.text));
  const candidates = content.length > 0 ? content : quotes;
  const frequency = new Map();
  for (const { terms } of candidates) {
    for (const term of terms) frequency.set(term, (frequency.get(term) ?? 0) + 1);
  }

  const first = candidates[0].seconds;
  const span = candidates.at(-1).seconds - first + 1;
  const windowCount = Math.min(MAX_HIGHLIGHTS, candidates.length);
  const windows = new Array(windowCount);
  for (const quote of candidates) {
    let topicality = 0;
    for (const term of quote.terms) topicality += Math.min(4, Math.log2(frequency.get(term)));
    quote.score = topicality / Math.max(1, quote.terms.size) +
      Math.min(quote.wordCount, 16) / 8 + Number(COMPLETE_SENTENCE.test(quote.text)) -
      Number(QUESTION.test(quote.text));
    const window = Math.floor((quote.seconds - first) * windowCount / span);
    if (windows[window] === undefined || quote.score > windows[window].score) windows[window] = quote;
  }

  const selected = new Set(windows.filter(Boolean));
  while (selected.size < windowCount) {
    let best;
    for (const quote of candidates) {
      if (!selected.has(quote) && (!best || quote.score > best.score)) best = quote;
    }
    selected.add(best);
  }
  return candidates.filter(quote => selected.has(quote)).map(({ seconds, text }) => ({ seconds, text }));
}
