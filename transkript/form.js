import { buildCitation } from '../zeitlink/citation.js';
import { extractTranscriptHighlights } from '../tools/transcript-highlights.js';

const english = document.documentElement.lang === 'en';
const messages = english ? {
  video: 'Enter a YouTube video link.',
  mismatch: 'The video ID in the transcript belongs to a different video.',
  missing_timestamps: 'Paste a transcript with its timestamps.',
  input_too_long: 'Use a transcript with no more than 300,000 characters.',
  timestamp_out_of_range: 'Use timestamps within the first 100 minutes.',
  invalid_timestamp: 'Use timestamps like 3:26 or 1:02:24.',
  invalid_webvtt_cue: 'Check the start and end times of this WebVTT cue.',
  webvtt_timestamp_map: 'Use a WebVTT file timed from the start of the YouTube video.',
  descending_timestamps: 'Keep timestamps in chronological order.',
  missing_cue_text: 'Add the transcript text after each timestamp.',
  no_spoken_text: 'Paste the spoken captions along with their timestamps.',
  no_selectable_quote: 'Use line breaks at the original timestamps so Alewei can extract a passage.',
  unknown: 'Alewei could not read this transcript. Check the timestamps and try again.',
  openVideo: 'Open YouTube at ',
  copied: 'Markdown copied.',
  selected: 'Markdown selected. Use your browser’s copy command.',
} : {
  video: 'Füge einen YouTube-Videolink ein.',
  mismatch: 'Die Video-ID im Transkript gehört zu einem anderen Video.',
  missing_timestamps: 'Füge ein Transkript mit seinen Zeitmarken ein.',
  input_too_long: 'Verwende ein Transkript mit höchstens 300.000 Zeichen.',
  timestamp_out_of_range: 'Verwende Zeitmarken innerhalb der ersten 100 Minuten.',
  invalid_timestamp: 'Verwende Zeitmarken wie 3:26 oder 1:02:24.',
  invalid_webvtt_cue: 'Prüfe Start- und Endzeit dieses WebVTT-Abschnitts.',
  webvtt_timestamp_map: 'Verwende eine WebVTT-Datei mit Zeiten ab Beginn des YouTube-Videos.',
  descending_timestamps: 'Belasse die Zeitmarken in ihrer chronologischen Reihenfolge.',
  missing_cue_text: 'Füge hinter jeder Zeitmarke den zugehörigen Text ein.',
  no_spoken_text: 'Füge den gesprochenen Text mit seinen Zeitmarken ein.',
  no_selectable_quote: 'Verwende die ursprünglichen Zeitmarken mit Zeilenumbrüchen, damit Alewei einen Ausschnitt auswählen kann.',
  unknown: 'Alewei konnte dieses Transkript nicht lesen. Prüfe die Zeitmarken und versuche es erneut.',
  openVideo: 'YouTube öffnen bei ',
  copied: 'Markdown kopiert.',
  selected: 'Markdown markiert. Du kannst den Text jetzt kopieren.',
};

const form = document.querySelector('#transcript-form');
const video = document.querySelector('#transcript-video');
const input = document.querySelector('#transcript-text');
const status = document.querySelector('#transcript-status');
const result = document.querySelector('#transcript-result');
const list = document.querySelector('.transcript-results');
const heading = document.querySelector('#transcript-heading');
const markdown = document.querySelector('#transcript-markdown');
const preview = document.querySelector('#transcript-export-preview');
const copyStatus = document.querySelector('#transcript-copy-status');
const copyButton = document.querySelector('#transcript-copy');

function clearResult() {
  result.hidden = true;
  list.replaceChildren();
  status.textContent = '';
  markdown.value = '';
  preview.open = false;
  copyStatus.textContent = '';
  video.removeAttribute('aria-invalid');
  input.removeAttribute('aria-invalid');
}

function showError(field, message) {
  status.textContent = message;
  field.setAttribute('aria-invalid', 'true');
  field.focus();
}

function renderHighlight(cited, text) {
  const item = document.createElement('li');
  const link = document.createElement('a');
  link.href = cited.url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = cited.label;
  link.setAttribute('aria-label', messages.openVideo + cited.label);
  const passage = document.createElement('p');
  passage.textContent = text;
  item.append(link, passage);
  return item;
}

form.addEventListener('input', clearResult);
form.addEventListener('submit', event => {
  event.preventDefault();
  clearResult();

  const cited = buildCitation(video.value, '0', '');
  if (cited.error) {
    showError(video, messages.video);
    return;
  }
  const header = /^Video ID:[ 	]*([A-Za-z0-9_-]{11})[ 	]*$/imu.exec(input.value)?.[1];
  if (header && header !== new URL(cited.url).searchParams.get('v')) {
    showError(input, messages.mismatch);
    return;
  }
  let highlights;
  try {
    highlights = extractTranscriptHighlights(input.value);
  } catch (error) {
    const message = messages[error?.code] ?? messages.unknown;
    const hint = Number.isSafeInteger(error?.line)
      ? english ? ` Check line ${error.line}.` : ` Prüfe Zeile ${error.line}.`
      : '';
    showError(input, message + hint);
    return;
  }

  const citations = highlights.map(({ seconds, text }) => ({
    ...buildCitation(cited.url, String(seconds), text),
    text,
  }));
  list.replaceChildren(...citations.map(citation => renderHighlight(citation, citation.text)));
  markdown.value = citations.map(citation => `- ${citation.markdown}`).join('\n');
  result.hidden = false;
  heading.focus();
});
copyButton.addEventListener('click', async () => {
  const snapshot = markdown.value;
  if (!snapshot || copyButton.disabled) return;
  copyButton.disabled = true;
  try {
    await navigator.clipboard.writeText(snapshot);
    if (markdown.value === snapshot) copyStatus.textContent = messages.copied;
  } catch {
    if (markdown.value !== snapshot) return;
    preview.open = true;
    markdown.focus();
    markdown.select();
    copyStatus.textContent = messages.selected;
  } finally {
    copyButton.disabled = false;
  }
});
form.hidden = false;
