import { clockLabel, videoIdPattern } from '../zeitlink/citation.js';
import {
  MAX_PASTED_TRANSCRIPT_CHARS,
  isClipboardChapter,
  normalizeLinkedTranscript,
  readClipboardCue,
  TRANSCRIPT_CLOCK_PATTERN,
} from '../support/clipboard-parser.js';

const MAX_VIDEO_SECONDS = 100 * 60;
const HOSTED_TRANSCRIPT_EDGE_SECONDS = 120;
const MAX_HIGHLIGHTS = 5;
const MAX_QUOTE_CHARS = 540;
const MAX_CUE_SPAN_SECONDS = 18;
const MAX_CUES_PER_QUOTE = 5;
const TIMED_LINE = new RegExp(
  `^(?:\\[(${TRANSCRIPT_CLOCK_PATTERN})\\]|(${TRANSCRIPT_CLOCK_PATTERN}))(?=\\s|$)(?:\\s+(.*))?$`,
  'u',
);
const WEBVTT_HEADER = /^\uFEFF?WEBVTT(?:[ \t][^\r\n]*)?(?:[\r\n]|$)/u;
const WEBVTT_CLOCK = '(?:\\d{2,}:)?[0-5]\\d:[0-5]\\d\\.\\d{3}';
const WEBVTT_TIMING = new RegExp(
  '^(' + WEBVTT_CLOCK + ')[ \\t]+-->[ \\t]+(' + WEBVTT_CLOCK + ')(?:[ \\t]+.*)?$',
  'u',
);
const SRT_HEADER = /^\s*(?:\d+[ \t]*(?:\r\n|[\n\r])[ \t]*)?\d{2,}:\d{2}:\d{2},/u;
const SRT_CLOCK = '\\d{2,}:[0-5]\\d:[0-5]\\d,\\d{3}';
const SRT_TIMING = new RegExp('^(' + SRT_CLOCK + ')[ \\t]+-->[ \\t]+(' + SRT_CLOCK + ')$', 'u');
const SRT_MARKUP = /<\/?(?:i|b|u|s|font)(?:[ \t][^<>]*)?>/giu;
const WEBVTT_MARKUP = new RegExp(
  '<(?:' + WEBVTT_CLOCK + '|\\/?(?:c|i|b|u|ruby|rt|v|lang)(?=[. \\t>])[^<>]*)>',
  'gu',
);
const WEBVTT_ENTITIES = { amp: '&', lt: '<', gt: '>', nbsp: ' ', lrm: '\u200E', rlm: '\u200F' };
const CLOCK_LIKE = /^\[?\d+:\d/u;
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

function captionMilliseconds(timestamp) {
  const [wholeSeconds, fraction] = timestamp.split(/[.,]/u);
  const seconds = wholeSeconds.split(':').reduce((total, unit) => total * 60 + Number(unit), 0);
  return seconds * 1000 + Number(fraction);
}

function parseWebVtt(input) {
  const lines = input.split(/\r\n|[\n\r]/u);
  const headerEnd = lines.findIndex((line, index) => index > 0 && !line.trim());
  const header = lines.slice(1, headerEnd < 0 ? lines.length : headerEnd);
  if (header.some(line => /^X-TIMESTAMP-MAP[ \t]*=/u.test(line.trim()))) {
    throw transcriptError('webvtt_timestamp_map');
  }
  return headerEnd < 0 ? [] : parseCaptionBlocks(lines, headerEnd + 1, 'webvtt');
}

function parseCaptionBlocks(lines, firstLine, format) {
  const webVtt = format === 'webvtt';
  const timingPattern = webVtt ? WEBVTT_TIMING : SRT_TIMING;
  const invalidCue = webVtt ? 'invalid_webvtt_cue' : 'invalid_srt_cue';
  const cues = [];
  let previousStart = 0;
  let cursor = firstLine;
  while (cursor < lines.length) {
    if (!lines[cursor].trim()) {
      cursor += 1;
      continue;
    }

    const blockStart = cursor;
    while (cursor < lines.length && lines[cursor].trim()) cursor += 1;
    const first = lines[blockStart].trim();
    if (webVtt && /^(?:NOTE(?:[ \t]|$)|STYLE$|REGION$)/u.test(first)) continue;

    const timingLine = first.includes('-->') ? blockStart : blockStart + 1;
    if (!webVtt && timingLine !== blockStart && !/^\d+$/u.test(first)) {
      throw transcriptError(invalidCue, blockStart + 1);
    }
    const timing = timingLine < cursor ? timingPattern.exec(lines[timingLine].trim()) : null;
    if (!timing) throw transcriptError(invalidCue, Math.min(timingLine + 1, cursor));

    const start = captionMilliseconds(timing[1]);
    const end = captionMilliseconds(timing[2]);
    if (start >= MAX_VIDEO_SECONDS * 1000) throw transcriptError('timestamp_out_of_range', timingLine + 1);
    if (!Number.isSafeInteger(end) || end <= start) throw transcriptError(invalidCue, timingLine + 1);
    if (start < previousStart) throw transcriptError('descending_timestamps', timingLine + 1);
    previousStart = start;

    const text = lines.slice(timingLine + 1, cursor).join(' ');
    const unstyled = webVtt
      ? text.replace(/<rt(?=[. \t>])[^<>]*>(?:(?!<\/?rt\b).)*<\/rt>/gu, '').replace(WEBVTT_MARKUP, '')
      : text.replace(SRT_MARKUP, '');
    const caption = unstyled.replace(/&(amp|lt|gt|nbsp|lrm|rlm);/gu, (_, entity) => WEBVTT_ENTITIES[entity])
      .replace(/\s+/gu, ' ').trim();
    if (caption) cues.push({ seconds: Math.floor(start / 1000), parts: [caption], line: timingLine + 1 });
  }
  return cues;
}

function readTimedText(input) {
  const cues = [];
  let cue;
  const lines = input.split(/\r\n|[\n\r\u2028\u2029]/u);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    const lineNumber = index + 1;
    if (line === '') continue;

    const written = TIMED_LINE.exec(line);
    const copied = readClipboardCue(line, lines[index + 1]?.trim());
    if (!written && !copied) {
      if (CLOCK_LIKE.test(line)) {
        if (/^\[?[1-9]\d{2,}:[0-5]\d(?:\]|\s|$)/u.test(line)) throw transcriptError('timestamp_out_of_range', lineNumber);
        throw transcriptError('invalid_timestamp', lineNumber);
      }
      if (!cue) continue;
      if (!(cue.copied && isClipboardChapter(line))) cue.parts.push(line);
      continue;
    }

    if (copied?.consumesNextLine) index += 1;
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
  return cues;
}

function parseTranscript(input, videoId = '') {
  if (typeof input !== 'string') throw transcriptError('invalid_input');
  if (input.length > MAX_PASTED_TRANSCRIPT_CHARS) throw transcriptError('input_too_long');
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/u.test(input)) {
    throw transcriptError('invalid_input');
  }

  let cues;
  if (WEBVTT_HEADER.test(input)) cues = parseWebVtt(input);
  else if (SRT_HEADER.test(input)) cues = parseCaptionBlocks(input.split(/\r\n|[\n\r]/u), 0, 'srt');
  else cues = readTimedText(normalizeLinkedTranscript(input, videoId).text);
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

/**
 * Formats the spoken cues for pasting into the Chrome side panel.
 * The video ID lets the extension check that the transcript belongs to its tab.
 */
export function prepareChromeTranscript(input, videoId) {
  if (typeof videoId !== 'string' || !videoIdPattern.test(videoId)) {
    throw transcriptError('invalid_video_id');
  }
  const cues = parseTranscript(input, videoId);
  const existingVideoId = /^\uFEFF?Video ID:[ \t]*([A-Za-z0-9_-]{11})[ \t]*$/imu.exec(input)?.[1];
  if (existingVideoId && existingVideoId !== videoId) throw transcriptError('mismatch');

  const text = [
    `Video ID: ${videoId}`,
    ...cues.map(({ seconds, text: cue }) => `[${clockLabel(seconds)}] ${cue}`),
  ].join('\n');
  if (text.length > MAX_PASTED_TRANSCRIPT_CHARS) throw transcriptError('input_too_long');

  const lastSeconds = cues.at(-1).seconds;
  // The actual duration is unknown here. A full transcript must reach within
  // two minutes of the end. Only reject when no possible duration has a middle cue.
  const longestPossibleDuration = Math.min(MAX_VIDEO_SECONDS, lastSeconds + HOSTED_TRANSCRIPT_EDGE_SECONDS);
  const hasHostedCoverage = cues[0].seconds <= HOSTED_TRANSCRIPT_EDGE_SECONDS &&
    cues.some(({ seconds }) => seconds * 3 > lastSeconds && seconds * 3 < longestPossibleDuration * 2);
  return { text, lastSeconds, hasHostedCoverage };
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
export function extractTranscriptHighlights(input, videoId) {
  const quotes = candidateQuotes(parseTranscript(input, videoId));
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
