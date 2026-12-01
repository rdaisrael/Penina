# Saved Hebrew story recordings

The main Reader (`PeninaPlus-Reader/index.html`) offers an **Audio Recording** checkbox immediately above Generate. When selected, Generate automatically creates audio after the new story is ready; with questions also selected, the button reads **Generate Story, Questions, Audio Recording**. It sends the title and pointed story text only, without question text, footnote numbers, translations, or HTML. The recording uses Azure's `en-US-BrianMultilingualNeural` voice. Leaving the checkbox unchecked does not call Azure. A failed recording can be retried without regenerating the story or questions.

After the complete MP3 and its metadata have been saved, the Reader offers playback, download, and a listening-page link. It prints a QR code on the first question page, including integrated worksheets and PDF output. The existing QR generator is bundled locally. JSON backups retain the recording reference; restoration checks the saved story hash before adding the QR. Replacing the story clears its recording from the current preview without deleting any previously shared recording.

## Server configuration

Configure these server environment variables before using real speech generation:

- `AZURE_SPEECH_KEY`: a key from an Azure Speech resource.
- `AZURE_SPEECH_REGION`: that same resource's region, for example `eastus`.
- `BLOB_READ_WRITE_TOKEN`: the existing Penina Blob storage token.

Keep the key server-side. No Azure key is accepted from or sent to the browser. The [Azure REST documentation](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/rest-text-to-speech) describes the regional endpoint, SSML body, authentication, and output formats. An Azure Free F0 Speech resource can be used; select its pricing tier in Azure. This code does not create an Azure account, resource, or paid plan.

## Storage and student access

The existing `api/game-scores` function handles `game=reader-audio`; no extra serverless function is added. POST requires a same-origin request and registered teacher access to the Reader. GET accepts only an opaque 64-character recording ID and supplies listening metadata without a login, so a student can scan the printed sheet.

MP3s and metadata use the existing Blob store under `reader-story-audio/v1/`. The IDs are keyed hashes of the teacher, voice, and exact normalized text. The files are shareable: anyone with a listening link or QR can hear that story. There is no public recording index and the listening page requests no indexing. Recordings have no automatic expiry; keep the files for as long as printed QR codes must work. Storage and playback use the existing hosting/storage service, while Azure is used only to synthesize new audio.

The quiz attachment implementation supplies the established Blob storage pattern. Story audio deliberately uses shareable MP3s rather than the quiz system's encrypted, authenticated five-minute WAV attachments, because printed worksheets must work without a student quiz session.

## Reliability and limits

Stories up to 30,000 characters are split at word boundaries into requests of at most 1,800 characters, well below Azure's ten-minute audio limit. Requests preserve nikud and escape SSML markup. Returned MP3 frames are validated and joined without per-chunk ID3/seek tables, producing one downloadable recording. Each completed part is saved so a retry after failure reuses it. The same teacher and story reuse the completed recording; simultaneous requests within one server instance share the in-flight operation. Separate server instances can still synthesize the same missing part concurrently before either saves it.

The existing Reader streaming-response helper keeps the browser connection alive while audio is generated and saved. Azure calls have 45-second timeouts; generation has a 240-second budget and the browser a 270-second timeout. A disconnected browser does not discard already saved parts. No success link or printable QR is returned until the final MP3 and metadata are stored.

Local checks use simulated Azure and storage responses. Actual pronunciation, Azure credentials, and hosted playback require a configured service and an explicitly authorized live check. Local implementation does not deploy or activate the feature.
