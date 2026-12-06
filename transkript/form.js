import { buildCitation } from '../zeitlink/citation.js';
import { MAX_PASTED_TRANSCRIPT_CHARS } from '../support/clipboard-parser.js';
import { extractTranscriptHighlights, prepareChromeTranscript } from '../tools/transcript-highlights.js';

const english = document.documentElement.lang === 'en';
const messages = english ? {
  video: 'Enter a YouTube video link.',
  mismatch: 'The transcript refers to a different video.',
  invalid_linked_timestamp: 'Use a YouTube timestamp link that matches the displayed time.',
  missing_timestamps: 'Paste a transcript with its timestamps.',
  input_too_long: 'Use a transcript with no more than 300,000 characters.',
  timestamp_out_of_range: 'Use timestamps within the first 100 minutes.',
  invalid_timestamp: 'Use timestamps like 3:26 or 1:02:24.',
  invalid_webvtt_cue: 'Check the start and end times of this WebVTT cue.',
  invalid_srt_cue: 'Check the numbering and start and end times of this SRT cue.',
  webvtt_timestamp_map: 'Use a WebVTT file timed from the start of the YouTube video.',
  descending_timestamps: 'Keep timestamps in chronological order.',
  missing_cue_text: 'Add the transcript text after each timestamp.',
  no_spoken_text: 'Paste the spoken captions along with their timestamps.',
  no_selectable_quote: 'Use line breaks at the original timestamps so Alewei can extract a passage.',
  unknown: 'Alewei could not read this transcript. Check the timestamps and try again.',
  openVideo: 'Open YouTube at ',
  exampleHeading: 'Sample transcript excerpts',
  exampleChromeHeading: 'Use the sample in the Chrome side panel',
  copied: 'Markdown copied.',
  selected: 'Markdown selected. Use your browser’s copy command.',
  transcriptCopied: 'Transcript copied. Paste it into the Alewei side panel.',
  transcriptSelected: 'Transcript selected. Use your browser’s copy command.',
  subtitleFileType: 'Choose an SRT (.srt) or WebVTT (.vtt) file.',
  subtitleFileUnreadable: 'This file could not be opened as text. Use UTF-8 or UTF-16.',
  subtitleFileEmpty: 'This subtitle file is empty.',
  subtitleFileLoaded: 'Subtitle text is ready to use.',
  previewHandoff: 'Already have Alewei 1.0.8? Copy this transcript for the preview',
  previewInstructions: 'Open the same video in the Chrome profile with Alewei 1.0.8. Paste the copied text into Alewei and select excerpts locally. This test needs no AI credits.',
  previewGuide: '/alewei-privacy/en/beta/#test-steps',
} : {
  video: 'Füge einen YouTube-Videolink ein.',
  mismatch: 'Das Transkript verweist auf ein anderes Video.',
  invalid_linked_timestamp: 'Verwende einen YouTube-Zeitlink, der zur angezeigten Zeit passt.',
  missing_timestamps: 'Füge ein Transkript mit seinen Zeitmarken ein.',
  input_too_long: 'Verwende ein Transkript mit höchstens 300.000 Zeichen.',
  timestamp_out_of_range: 'Verwende Zeitmarken innerhalb der ersten 100 Minuten.',
  invalid_timestamp: 'Verwende Zeitmarken wie 3:26 oder 1:02:24.',
  invalid_webvtt_cue: 'Prüfe Start- und Endzeit dieses WebVTT-Abschnitts.',
  invalid_srt_cue: 'Prüfe die Nummer sowie Start- und Endzeit dieses SRT-Abschnitts.',
  webvtt_timestamp_map: 'Verwende eine WebVTT-Datei mit Zeiten ab Beginn des YouTube-Videos.',
  descending_timestamps: 'Belasse die Zeitmarken in ihrer chronologischen Reihenfolge.',
  missing_cue_text: 'Füge hinter jeder Zeitmarke den zugehörigen Text ein.',
  no_spoken_text: 'Füge den gesprochenen Text mit seinen Zeitmarken ein.',
  no_selectable_quote: 'Verwende die ursprünglichen Zeitmarken mit Zeilenumbrüchen, damit Alewei einen Ausschnitt auswählen kann.',
  unknown: 'Alewei konnte dieses Transkript nicht lesen. Prüfe die Zeitmarken und versuche es erneut.',
  openVideo: 'YouTube öffnen bei ',
  exampleHeading: 'Ausschnitte aus dem Beispiel',
  exampleChromeHeading: 'Beispiel in der Chrome-Seitenleiste testen',
  copied: 'Markdown kopiert.',
  selected: 'Markdown markiert. Du kannst den Text jetzt kopieren.',
  transcriptCopied: 'Transkript kopiert. Füge es in die Alewei-Seitenleiste ein.',
  transcriptSelected: 'Transkript markiert. Du kannst den Text jetzt kopieren.',
  subtitleFileType: 'Wähle eine SRT- (.srt) oder WebVTT-Datei (.vtt).',
  subtitleFileUnreadable: 'Diese Datei konnte nicht als Text geöffnet werden. Verwende UTF-8 oder UTF-16.',
  subtitleFileEmpty: 'Diese Untertiteldatei ist leer.',
  subtitleFileLoaded: 'Der Untertiteltext ist eingefügt.',
  officialCaptionsLoading: 'Die Untertitel werden von media.ccc.de geladen.',
  officialCaptionsUnreadable: 'Die Untertitel konnten nicht geladen werden. Öffne die WebVTT-Datei und wähle sie unten als Untertiteldatei aus.',
  officialCaptionsLoaded: 'Die Untertitel sind eingefügt.',
  previewHandoff: 'Alewei 1.0.8 schon installiert? Transkript für den Vorabtest kopieren',
  previewInstructions: 'Öffne dasselbe Video im Chrome-Profil mit Alewei 1.0.8. Füge den kopierten Text in Alewei ein und wähle die Ausschnitte lokal aus. Der Test braucht kein KI-Guthaben.',
  previewGuide: '/alewei-privacy/beta/#testaufgabe',
};

const form = document.querySelector('#transcript-form');
const video = document.querySelector('#transcript-video');
const input = document.querySelector('#transcript-text');
const subtitleFile = document.querySelector('#transcript-file');
const subtitleFileStatus = document.querySelector('#transcript-file-status');
let fileRead = 0;
const status = document.querySelector('#transcript-status');
const result = document.querySelector('#transcript-result');
const list = document.querySelector('.transcript-results');
const heading = document.querySelector('#transcript-heading');
const ownHeading = heading.textContent;
const ownFeedback = document.querySelector('#transcript-own-feedback');
const previewNext = document.querySelector('#transcript-preview-next');
const exampleButton = document.querySelector('#transcript-example');
const exampleText = document.querySelector('#transcript-example-text');
const exampleSource = document.querySelector('#transcript-example-source');
const markdown = document.querySelector('#transcript-markdown');
const preview = document.querySelector('#transcript-export-preview');
const copyStatus = document.querySelector('#transcript-copy-status');
const copyButton = document.querySelector('#transcript-copy');
const chrome = document.querySelector('#transcript-chrome');
const chromeOutput = document.querySelector('#transcript-chrome-text');
const chromePreview = document.querySelector('#transcript-chrome-preview');
const chromeStatus = document.querySelector('#transcript-chrome-status');
const chromeVideo = document.querySelector('#transcript-chrome-video');
const chromeCopy = document.querySelector('#transcript-chrome-copy');
const chromeHint = document.querySelector('#transcript-chrome-hint');
const chromeSummary = chrome.querySelector('summary');
const chromeIntro = document.querySelector('#transcript-chrome-intro');
const chromeGuide = document.querySelector('#transcript-chrome-guide');
const currentChromeHandoff = {
  heading: chromeSummary.textContent,
  instructions: chromeIntro.textContent,
  guide: chromeGuide.getAttribute('href'),
};
const privateChromeHandoff = {
  heading: messages.previewHandoff,
  instructions: messages.previewInstructions,
  guide: messages.previewGuide,
};
const hostedMinimumEnd = Number(chrome.dataset.minimumEnd);
const hostedUntil = Date.parse(chrome.dataset.hostedUntil ?? '');
const localPreview = new URLSearchParams(location.search).get('mode') === 'local-preview';

function clearResult() {
  result.hidden = true;
  list.replaceChildren();
  status.textContent = '';
  markdown.value = '';
  preview.open = false;
  copyStatus.textContent = '';
  chrome.hidden = true;
  chrome.open = false;
  chromePreview.open = false;
  chromeOutput.value = '';
  chromeStatus.textContent = '';
  chromeHint.hidden = true;
  chromeVideo.removeAttribute('href');
  video.removeAttribute('aria-invalid');
  input.removeAttribute('aria-invalid');
}

function showError(field, message) {
  status.textContent = message;
  field.setAttribute('aria-invalid', 'true');
  field.focus();
}

function renderChromeHandoff(videoUrl, transcript) {
  const target = new URL(videoUrl);
  let prepared;
  try {
    prepared = prepareChromeTranscript(transcript, target.searchParams.get('v'));
  } catch {
    return;
  }
  const tooShortForHosted = prepared.lastSeconds < hostedMinimumEnd;
  const needsHostedCoverage = hostedMinimumEnd > 0 && !prepared.hasHostedCoverage;
  const hostedClosed = Date.now() >= hostedUntil;
  const usePrivatePreview = hostedMinimumEnd > 0 && (localPreview || hostedClosed || tooShortForHosted || needsHostedCoverage);
  const handoff = usePrivatePreview ? privateChromeHandoff : currentChromeHandoff;
  chromeSummary.textContent = handoff.heading;
  chromeIntro.textContent = handoff.instructions;
  chromeGuide.href = handoff.guide;
  chromeHint.hidden = localPreview || hostedClosed || !usePrivatePreview;

  target.searchParams.delete('t');
  chromeVideo.href = target.href;
  chromeOutput.value = prepared.text;
  chrome.hidden = false;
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

function renderSummary(videoUrl, highlights, example = false) {
  const citations = highlights.map(({ seconds, text }) => ({
    ...buildCitation(videoUrl, String(seconds), text),
    text,
  }));
  list.replaceChildren(...citations.map(citation => renderHighlight(citation, citation.text)));
  markdown.value = citations.map(citation => `- ${citation.markdown}`).join('\n');
  if (example) {
    const source = Array.from(exampleSource.childNodes, node =>
      node instanceof HTMLAnchorElement ? `[${node.textContent}](${node.href})` : node.textContent,
    ).join('').replace(/\s+/gu, ' ').trim();
    markdown.value += `\n\n${source}`;
  }
  if (exampleSource) exampleSource.hidden = !example;
  if (ownFeedback) ownFeedback.hidden = example;
  if (previewNext) previewNext.hidden = example || localPreview;
  heading.textContent = example ? messages.exampleHeading : ownHeading;
  result.hidden = false;
  if (!example) renderChromeHandoff(videoUrl, input.value);
  heading.focus();
}

if (exampleButton && exampleText && exampleSource) {
  const exampleVideo = exampleButton.dataset.video;
  const exampleTranscript = exampleText.content.textContent;
  const renderExample = () => {
    fileRead += 1;
    clearResult();
    renderSummary(exampleVideo, extractTranscriptHighlights(exampleTranscript), true);
  };
  exampleButton.addEventListener('click', renderExample);
  exampleButton.hidden = false;
  if (localPreview && location.hash === '#transcript-chrome') {
    renderExample();
    renderChromeHandoff(exampleVideo, exampleTranscript);
    if (!chrome.hidden) {
      chromeSummary.textContent = messages.exampleChromeHeading;
      chrome.open = true;
      window.addEventListener('load', () => chromeSummary.focus(), { once: true });
    }
  }
}

form.addEventListener('input', event => {
  if (event.target !== subtitleFile) clearResult();
});
input.addEventListener('input', () => {
  fileRead += 1;
  if (subtitleFileStatus) subtitleFileStatus.textContent = '';
});

subtitleFile?.addEventListener('change', async () => {
  const file = subtitleFile.files[0];
  const read = ++fileRead;
  if (!file) return;
  subtitleFile.value = '';
  subtitleFileStatus.textContent = '';

  if (!/\.(?:srt|vtt)$/iu.test(file.name)) {
    subtitleFileStatus.textContent = messages.subtitleFileType;
    return;
  }
  // Reject large files before reading them, with room for multi-byte text and its BOM.
  if (file.size > 4 * MAX_PASTED_TRANSCRIPT_CHARS + 3) {
    subtitleFileStatus.textContent = messages.input_too_long;
    return;
  }

  let text;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le'
      : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8';
    text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    if (read === fileRead) subtitleFileStatus.textContent = messages.subtitleFileUnreadable;
    return;
  }
  if (read !== fileRead) return;
  if (text.length > MAX_PASTED_TRANSCRIPT_CHARS) {
    subtitleFileStatus.textContent = messages.input_too_long;
    return;
  }
  if (!text.trim()) {
    subtitleFileStatus.textContent = messages.subtitleFileEmpty;
    return;
  }

  input.value = text;
  clearResult();
  subtitleFileStatus.textContent = messages.subtitleFileLoaded;
});
const officialExample = document.querySelector('#transcript-official-example');
if (officialExample) {
  const panel = officialExample.closest('details');
  const message = document.querySelector('#transcript-official-example-status');
  if (location.hash === '#' + panel.id) panel.open = true;
  officialExample.hidden = false;
  officialExample.addEventListener('click', async () => {
    const read = ++fileRead;
    if (!video.value.trim()) video.value = officialExample.dataset.video;
    const previousVideo = video.value;
    officialExample.disabled = true;
    message.textContent = messages.officialCaptionsLoading;
    try {
      const response = await fetch(officialExample.dataset.captions, {
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) throw new Error('Caption request failed');
      const text = await response.text();
      if (text.length > MAX_PASTED_TRANSCRIPT_CHARS || !/^\uFEFF?WEBVTT(?:[ \t\r\n]|$)/u.test(text)) {
        throw new Error('Unexpected caption format');
      }
      if (read !== fileRead || previousVideo !== video.value) {
        message.textContent = '';
        return;
      }
      video.value = officialExample.dataset.video;
      input.value = text;
      message.textContent = messages.officialCaptionsLoaded;
      form.requestSubmit();
      if (!chrome.hidden) {
        chrome.open = true;
        chromeSummary.focus();
      }
    } catch {
      message.textContent = read === fileRead ? messages.officialCaptionsUnreadable : '';
    } finally {
      officialExample.disabled = false;
    }
  });
}

form.addEventListener('submit', event => {
  event.preventDefault();
  clearResult();

  const cited = buildCitation(video.value, '0', '');
  if (cited.error) {
    showError(video, messages.video);
    return;
  }
  const videoId = new URL(cited.url).searchParams.get('v');
  const header = /^Video ID:[ 	]*([A-Za-z0-9_-]{11})[ 	]*$/imu.exec(input.value)?.[1];
  if (header && header !== videoId) {
    showError(input, messages.mismatch);
    return;
  }
  let highlights;
  try {
    highlights = extractTranscriptHighlights(input.value, videoId);
  } catch (error) {
    const message = messages[error?.code] ?? messages.unknown;
    const hint = Number.isSafeInteger(error?.line)
      ? english ? ` Check line ${error.line}.` : ` Prüfe Zeile ${error.line}.`
      : '';
    showError(input, message + hint);
    return;
  }

  renderSummary(cited.url, highlights);
});
function bindCopy(button, field, fallback, notification, copied, selected) {
  button.addEventListener('click', async () => {
    const snapshot = field.value;
    if (!snapshot || button.disabled) return;
    button.disabled = true;
    try {
      await navigator.clipboard.writeText(snapshot);
      if (field.value === snapshot) notification.textContent = copied;
    } catch {
      if (field.value !== snapshot) return;
      fallback.open = true;
      field.focus();
      field.select();
      notification.textContent = selected;
    } finally {
      button.disabled = false;
    }
  });
}

bindCopy(copyButton, markdown, preview, copyStatus, messages.copied, messages.selected);
bindCopy(chromeCopy, chromeOutput, chromePreview, chromeStatus, messages.transcriptCopied, messages.transcriptSelected);
form.hidden = false;
