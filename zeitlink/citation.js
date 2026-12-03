export const videoIdPattern = /^[A-Za-z0-9_-]{11}$/u;
const watchHosts = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com']);

function readVideo(input) {
  let url;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }

  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) {
    return null;
  }

  let id;
  if (url.hostname === 'youtu.be') {
    id = /^\/([A-Za-z0-9_-]{11})\/?$/u.exec(url.pathname)?.[1];
  } else if (watchHosts.has(url.hostname)) {
    if (/^\/watch\/?$/u.test(url.pathname) && url.searchParams.getAll('v').length === 1) {
      id = url.searchParams.get('v');
    } else {
      id = /^\/(?:shorts|live|embed)\/([A-Za-z0-9_-]{11})\/?$/u.exec(url.pathname)?.[1];
    }
  } else if (url.hostname === 'www.youtube-nocookie.com') {
    id = /^\/embed\/([A-Za-z0-9_-]{11})\/?$/u.exec(url.pathname)?.[1];
  }

  if (!id || !videoIdPattern.test(id)) return null;
  return { id, time: url.searchParams.get('t') ?? url.searchParams.get('start') };
}

function readTimestamp(input) {
  const value = input.trim().toLowerCase();
  if (!value) return null;

  if (/^\d+s?$/u.test(value)) {
    const seconds = Number(value.replace(/s$/u, ''));
    return Number.isSafeInteger(seconds) ? seconds : null;
  }

  const clock = /^(?:(\d+):)?(\d+):([0-5]\d)$/u.exec(value);
  if (clock) {
    const [, hours, minutes, seconds] = clock;
    if (hours !== undefined && Number(minutes) >= 60) return null;
    const total = Number(hours ?? 0) * 3600 + Number(minutes) * 60 + Number(seconds);
    return Number.isSafeInteger(total) ? total : null;
  }

  const units = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/u.exec(value);
  if (!units) return null;
  const total = Number(units[1] ?? 0) * 3600 + Number(units[2] ?? 0) * 60 + Number(units[3] ?? 0);
  return Number.isSafeInteger(total) ? total : null;
}

export function clockLabel(total) {
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const seconds = String(total % 60).padStart(2, '0');
  return hours ? hours + ':' + String(minutes).padStart(2, '0') + ':' + seconds : minutes + ':' + seconds;
}

export function buildCitation(videoInput, timeInput, noteInput) {
  const video = readVideo(videoInput);
  if (!video) return { error: 'video' };

  const seconds = readTimestamp(timeInput.trim() || video.time || '');
  if (seconds === null) return { error: 'time' };

  const url = new URL('https://www.youtube.com/watch');
  url.searchParams.set('v', video.id);
  url.searchParams.set('t', seconds + 's');
  const label = clockLabel(seconds);
  // Keep the user's text literal when pasted into a Markdown editor.
  const note = noteInput.trim().replace(/\s+/gu, ' ').replace(/[!-/:-@[-\x60{-~]/gu, '\\$&');

  return { url: url.href, label, markdown: '[' + label + '](' + url.href + ')' + (note ? ' — ' + note : '') };
}
