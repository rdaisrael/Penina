# Saved Hebrew story recordings

Selecting **Audio Recording** before Generate creates a recording of the title and story. PP Reader sends the Hebrew text to Phonikud, including its nikud. Pointed text uses the service's diacritics mode. For a chunk without vowels, Phonikud supplies the pointing. Question text, footnotes, and translations are excluded.

## Server configuration

PP Reader uses the public [Phonikud TTS Space](https://huggingface.co/spaces/Phonikud/phonikud-tts) by default. Set the optional server variable `PHONIKUD_GENERATE_URL` to the full `/generate` URL of a compatible hosted instance to use that instead. The [Phonikud TTS repository](https://github.com/phonikud/phonikud-tts) identifies its license as noncommercial.

The server converts the returned PCM WAV to MP3 using the [LAME JavaScript encoder](https://github.com/zhuker/lamejs). The existing `BLOB_READ_WRITE_TOKEN` provides recording storage. Previously shared Brian and Avri recordings continue to use their saved MP3s.

## Storage and playback

The existing reader-audio endpoint requires teacher access to generate a recording. It stores MP3s and metadata under `reader-story-audio/v1/`. The recording ID is derived from the teacher, voice, and exact story text. Anyone with the listening link or printed QR code can play the saved audio. The speech service only receives requests when creating audio. JSON backups retain the recording reference and restoration checks the saved story hash.

Stories up to 30,000 characters are split at word boundaries. Each finished MP3 part is saved so a retry can resume. Provider requests time out after 90 seconds, with an overall generation budget of 240 seconds. The Reader issues a printable QR code only after the recording and metadata are saved.
