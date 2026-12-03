# Saved Hebrew story recordings

Selecting **Audio Recording** before Generate creates a recording of the title and story. PP Reader sends the Hebrew text to Phonikud, including its nikud. Pointed text uses the service's diacritics mode. For a chunk without vowels, Phonikud supplies the pointing. Question text, footnotes, and translations are excluded.

## Server configuration

PP Reader uses the public [Phonikud TTS Space](https://huggingface.co/spaces/Phonikud/phonikud-tts) by default. Set the optional server variable `PHONIKUD_GENERATE_URL` to the full `/generate` URL of a compatible hosted instance to use that instead. The [Phonikud TTS repository](https://github.com/phonikud/phonikud-tts) identifies its license as noncommercial.

The server converts the returned PCM WAV to MP3 using the [LAME JavaScript encoder](https://github.com/zhuker/lamejs). The existing `BLOB_READ_WRITE_TOKEN` provides recording storage. Previously shared Brian and Avri recordings continue to use their saved MP3s.

## Storage and playback

The existing reader-audio endpoint requires teacher access to generate a recording. It stores MP3s and metadata under `reader-story-audio/v1/`. The recording ID is derived from the teacher, voice, and exact story text. Anyone with the listening link or printed QR code can play the saved audio. The speech service only receives requests when creating audio. JSON backups retain the recording reference and restoration checks the saved story hash.

Stories up to 30,000 characters are split at word boundaries. Each finished MP3 part is saved so a retry can resume. Provider requests time out after 90 seconds, with an overall generation budget of 240 seconds. The Reader issues a printable QR code only after the recording and metadata are saved.

## Teacher-recorded listening pages

The Reader's “After story generation, record audio” choice creates a microphone
slot for each nonempty story-body paragraph, or one slot for the entire story.
Each take supports up to five minutes. After recording all slots, choose
“Save recordings and create listening page.” Unsaved takes remain available for
playback, download, and retry if an upload fails.

Teacher uploads reuse the quiz recorder's mono 16 kHz PCM WAV encoding,
1,500,000-byte upload parts, SHA-256 integrity validation, and owner-scoped
storage. The Reader endpoint authenticates the teacher's Reader entitlement for
both `teacher-upload` and `teacher-publish`. Publication verifies all recordings
under that teacher's owner ID before creating immutable public WAV files and a
`teacher-v1` manifest. No speech generation service is used for this flow.

The existing `listen.html?id=…` page supports both older generated recordings
and teacher manifests. Paragraph manifests provide a selector in reading order;
whole-story manifests use the existing single player. Playback speed, downloads,
and the printed worksheet QR link remain available. The existing JSON backup
stores the saved listening-page reference, not unsaved microphone takes.

Local checks: `tests/reader-teacher-listening.browser.cjs` covers microphone
capture with a browser test source, upload retry, QR creation, ordered paragraph
selection, and reload using simulated storage. `tests/reader-story-audio.test.js`
checks manifest persistence, owner-scoped lookup, missing recordings, and corrupt
audio. These checks do not verify deployed storage configuration.
