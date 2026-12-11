# SRN - Web Audio Player

Modern Liquid Glass & Frosted Glass music player for Web and Android (`SRN.apk`), featuring:

- 320kbps online streaming & synced lyrics
- 10-band EQ (`Vocal Clarity`, `Bass Boost`, `Club`), Spatial Atmos Wide Mode & Automix V2
- Native Android lock screen & notification player controls (`SrnMediaService`)
- Direct local song downloading (`Downloads/SRN/`) & resume-where-left-off playback persistence
- 5-step SRN Setup Studio & Listener Pass, Playlists, and non-repeating Fisher-Yates Shuffle

## Checking queue quality (dev tool)

Run `npm run dev`, open http://localhost:3000, press F12 and in the Console run:

```js
await srnQueueReport()                                      // built-in list of well-known songs
await srnQueueReport(['2pac all eyez on me', 'arijit singh tum hi ho'])
copy(await srnQueueReport())                                // copy the whole report to the clipboard
```

It builds the real queue for each song with the real network and flags rows that look wrong
(`OFF-GENRE`, `NO-GENRE-INFO`, `SAME-ARTIST-4+`, `DUPLICATE`). The tool exists only in dev mode and is not in the app build.
