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
export const VERSION = "0.4.0";
