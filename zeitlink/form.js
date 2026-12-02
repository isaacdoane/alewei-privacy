import { buildCitation } from './citation.js';

const form = document.querySelector('#citation-form');
const video = form.querySelector('#video-url');
const time = form.querySelector('#timestamp');
const note = form.querySelector('#source-note');
const result = form.querySelector('#citation-result');
const link = result.querySelector('#open-video');
const markdown = result.querySelector('#citation-markdown');
const status = form.querySelector('#citation-status');

const messages = document.documentElement.lang === 'de' ? {
  video: 'Gib einen Link zu einem YouTube-Video ein.',
  time: 'Gib eine Zeitmarke ein, etwa 3:26, 1:02:30 oder die Anzahl der Sekunden.',
  ready: 'Dein Zeitlink und die Markdown-Zeile sind fertig.',
  copied: 'Kopiert.',
  selected: 'Text markiert. Du kannst ihn jetzt kopieren.',
} : {
  video: 'Enter a YouTube video link.',
  time: 'Enter a timestamp, for example 3:26, 1:02:30, or 206 for 206 seconds.',
  ready: 'Your timestamp link and Markdown line are ready.',
  copied: 'Copied.',
  selected: 'Text selected and ready to copy.',
};

form.addEventListener('input', () => {
  result.hidden = true;
  status.textContent = '';
  video.removeAttribute('aria-invalid');
  time.removeAttribute('aria-invalid');
});

form.addEventListener('submit', event => {
  event.preventDefault();
  const citation = buildCitation(video.value, time.value, note.value);
  if (citation.error) {
    const invalidField = citation.error === 'video' ? video : time;
    status.textContent = messages[citation.error];
    invalidField.setAttribute('aria-invalid', 'true');
    invalidField.focus();
    return;
  }

  link.href = citation.url;
  link.textContent = link.dataset.label + ' ' + citation.label;
  markdown.value = citation.markdown;
  result.hidden = false;
  status.textContent = messages.ready;
  markdown.focus();
});

form.querySelector('#copy-citation').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(markdown.value);
    status.textContent = messages.copied;
  } catch {
    markdown.focus();
    markdown.select();
    status.textContent = messages.selected;
  }
});

form.hidden = false;
