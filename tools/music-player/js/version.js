// Music Player version, shown bottom right and in the profile popover. Pre-launch
// 0.MINOR.PATCH like the other tools: MINOR for a feature round, PATCH for fixes and small
// additions. Bump with every change to the tool and update the ?v= values in index.html
// (cache busting).
//
// 0.1.0  First version: library (tabs, search, filters, columns, virtualized groups),
//        playlist with drag and drop, playback with lyrics, info, outputs, sources,
//        fullscreen; mock client for ?mock=1 and the Pages demo.
// 0.2.0  Stars per Home Assistant user on all devices, avatar from HA, playlist expands
//        to full height, dashboard icon.
// 0.3.0  Cover crossfade when several covers exist, fullscreen visualizer (simulated beat
//        or microphone) with karaoke line.
// 0.3.1  Version number bottom right and in the profile popover.
// 0.4.0  Lists no longer show every group several times (one group request at a time),
//        filter by star rating, playlist panel in fullscreen, fullscreen lyrics as one
//        centred column (also on ultrawide screens).
// 0.5.0  Quiz tab "Tip of the Tongue" (clips from genre, decade, playlist or rated tracks;
//        multiple choice or answer by voice with points for artist and title), karaoke
//        score (microphone voice + speech recognition per lyric line), leaderboards in
//        this browser with the Home Assistant first name prefilled; /ma gateway in compose.
// 0.5.1  Fullscreen playlist is an overlay (player keeps its width); karaoke and lyrics
//        keep clear of it and wrap; karaoke fills word by word across wrapped lines.
// 0.6.0  Header logo opens the tool overview (shared launcher); Home button removed
// 0.6.1  Tool overview links always open in the same window
// 0.7.0  Features from Mp3MetaMaster: Track info edits title, version, numbers, genres,
//        tempo (measure by microphone or tap, Music Assistant analysis) and covers (delete,
//        main, photo/file, iTunes search); lyrics editor (lrclib import, paste, tap sync,
//        timeline, shift, two-point rescale, undo, LRC export) from the lyrics panel and
//        karaoke; waveform style for the visualizer; simulated beat uses the known tempo.
// 0.8.0  File backend (music-api on the NAS): edits, covers and lyrics are written into the
//        MP3 files themselves, "Analyze" measures BPM over the whole file, AI Sync (Whisper)
//        times the lyrics; without the backend everything works as in 0.7.0.
export const VERSION = "0.8.0";
