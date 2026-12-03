import { MAX_PASTED_TRANSCRIPT_CHARS, preparePastedTranscript, readClipboardCue, TRANSCRIPT_CLOCK_PATTERN } from './clipboard-parser.js';

const messages = document.documentElement.lang === 'de' ? {
  size: 'Das Transkript darf höchstens 300.000 Zeichen enthalten.',
  regular: 'Der Text enthält bereits erkennbare Zeitmarken. Füge ihn direkt in die Alewei-Seitenleiste ein.',
  incomplete: 'Kopiere den gesamten Transkriptbereich mit Zeitmarken aus einem Video von 45 bis 100 Minuten. Die Hilfe erkennt die deutsche und englische Zeitangabe von YouTube.',
  ready: 'Der Text ist bereit. Kopiere ihn und füge ihn im Tab mit demselben Video in Alewei ein.',
  copied: 'Kopiert. Wechsle zum Video und füge den Text in Alewei ein.',
  select: 'Der Text ist markiert. Kopiere ihn mit Strg+C oder ⌘C.',
} : {
  size: 'The transcript must be 300,000 characters or fewer.',
  regular: 'This text already has readable timestamps. Paste it directly into the Alewei side panel.',
  incomplete: 'Copy the entire timestamped transcript from a 45–100 minute video. This helper recognizes English and German YouTube time labels.',
  ready: 'The text is ready. Copy it and paste it into Alewei in the tab with the same video.',
  copied: 'Copied. Switch to the video and paste the text into Alewei.',
  select: 'The text is selected. Press Ctrl+C or ⌘C to copy it.',
};

const help = document.querySelector('.clipboard-help');
const input = help.querySelector('#clipboard-input');
const output = help.querySelector('#clipboard-output');
const result = help.querySelector('[data-result]');
const status = help.querySelector('[role="status"]');
const regularClock = new RegExp(`^(?:\\[${TRANSCRIPT_CLOCK_PATTERN}\\]|${TRANSCRIPT_CLOCK_PATTERN})(?=\\s|$)`, 'u');

function clearResult() {
  result.hidden = true;
  output.value = '';
  status.textContent = '';
}

input.addEventListener('input', clearResult);
help.querySelector('[data-format]').addEventListener('click', () => {
  clearResult();
  const source = input.value;
  if (source.length > MAX_PASTED_TRANSCRIPT_CHARS) {
    status.textContent = messages.size;
    return;
  }
  const lines = source.split(/\r?\n/u);
  const firstCue = lines.findIndex(line => regularClock.test(line.trim()) || readClipboardCue(line.trim()));
  const preamble = firstCue < 0 ? [] : lines.slice(0, firstCue);
  const videoHeader = preamble.map(line => line.trim()).find(line => line.startsWith('Video ID:'));
  const normalized = preparePastedTranscript(source, videoHeader?.slice(9).trim() ?? '');
  if (!normalized) {
    status.textContent = messages.incomplete;
    return;
  }
  if (!lines.some(line => readClipboardCue(line.trim()))) {
    status.textContent = messages.regular;
    return;
  }
  // Retain original attribution and video identity in case the source includes them.
  const text = [...preamble, normalized].join('\n');
  if (text.length > MAX_PASTED_TRANSCRIPT_CHARS) {
    status.textContent = messages.size;
    return;
  }
  output.value = text;
  result.hidden = false;
  status.textContent = messages.ready;
  output.focus();
  output.select();
});

help.querySelector('[data-copy]').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(output.value);
    status.textContent = messages.copied;
  } catch {
    output.focus();
    output.select();
    status.textContent = messages.select;
  }
});

help.hidden = false;
for (const link of document.querySelectorAll(`a[href="#${help.id}"]`)) {
  link.addEventListener('click', () => { help.open = true; });
}
if (window.location.hash === `#${help.id}`) {
  help.open = true;
  help.scrollIntoView();
}
