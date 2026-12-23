export type YouTubeInput =
  | { kind: 'video'; videoId: string }
  | { kind: 'channel-live'; path: string }
  | { kind: 'playlist'; playlistId: string }
  | { kind: 'invalid' }
  | { kind: 'search' };

const videoIdPattern = /^[A-Za-z0-9_-]{11}$/;
const playlistIdPattern = /^(?:PL|OL|RD|UU|FL|LL|WL|UL|PU)[A-Za-z0-9_-]{8,}$/;
const youtubeHosts = new Set([
  'youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com',
  'youtube-nocookie.com', 'www.youtube-nocookie.com', 'youtu.be', 'www.youtu.be',
]);

function fromPlaylist(id: string): YouTubeInput {
  // Radio mixes sometimes contain the seed video ID directly.
  const seed = id.match(/^RD([A-Za-z0-9_-]{11})$/)?.[1];
  return seed ? { kind: 'video', videoId: seed } : { kind: 'playlist', playlistId: id };
}

export function parseYouTubeInput(input: string): YouTubeInput {
  const value = input.trim();
  if (videoIdPattern.test(value)) return { kind: 'video', videoId: value };
  if (playlistIdPattern.test(value)) return fromPlaylist(value);
  const looksLikeUrl = /^(?:https?:\/\/|(?:www\.|m\.|music\.)?youtube(?:-nocookie)?\.com(?:\/|$)|(?:www\.)?youtu\.be(?:\/|$))/i.test(value);
  if (!looksLikeUrl) return { kind: 'search' };

  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value);
    const host = url.hostname.toLowerCase();
    if (!youtubeHosts.has(host) || !['http:', 'https:'].includes(url.protocol)) return { kind: 'invalid' };
    const segments = url.pathname.split('/').filter(Boolean);
    if (host === 'youtu.be' || host === 'www.youtu.be') {
      return videoIdPattern.test(segments[0] || '') ? { kind: 'video', videoId: segments[0] } : { kind: 'invalid' };
    }
    const queryId = url.searchParams.get('v');
    if (queryId && videoIdPattern.test(queryId)) return { kind: 'video', videoId: queryId };
    if (['live', 'shorts', 'embed', 'v'].includes(segments[0]) && videoIdPattern.test(segments[1] || '')) {
      return { kind: 'video', videoId: segments[1] };
    }
    const channelLive = (segments[0]?.startsWith('@') && segments.length === 2 && segments[1] === 'live') ||
      (['channel', 'c', 'user'].includes(segments[0]) && segments.length === 3 && segments[2] === 'live');
    if (channelLive) return { kind: 'channel-live', path: url.pathname.replace(/\/$/, '') };
    const list = url.searchParams.get('list');
    if (list && playlistIdPattern.test(list)) return fromPlaylist(list);
    return { kind: 'invalid' };
  } catch {
    return { kind: 'invalid' };
  }
}

export function liveVideoIdFromPage(html: string): string | null {
  const marker = /ytInitialPlayerResponse\s*=\s*/.exec(html);
  if (!marker) return null;
  const start = marker.index + marker[0].length;
  if (html[start] !== '{') return null;
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (let i = start; i < html.length; i++) {
    const char = html[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) {
      try {
        const player = JSON.parse(html.slice(start, i + 1));
        const details = player.videoDetails;
        const live = details?.isLive === true ||
          player.microformat?.playerMicroformatRenderer?.liveBroadcastDetails?.isLiveNow === true;
        return live && videoIdPattern.test(details?.videoId || '') ? details.videoId : null;
      } catch {
        return null;
      }
    }
  }
  return null;
}
