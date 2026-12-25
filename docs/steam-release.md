# Steam release: what is left

The game, the desktop app (`desktop/`) and its save file are ready. The steps
below need an account or a decision of the owner, in this order.

## Only the owner can do

1. Open a Steamworks account, pay the fee for one game, and note the app ID.
2. Join the Apple Developer Program, and make a "Developer ID Application"
   certificate. Without it, macOS blocks the app.
3. Get a Windows code signing certificate or a cloud signing service. Without it,
   Windows warns before the first start.
4. Settle the rights: the elder sign in `src/render/elder-sign.ts` is traced from a
   picture, so it needs permission or a new drawing. The music was made with Suno
   on a Pro plan, which allows commercial use. Steam asks for AI content to be
   declared in its content survey.
5. Try the Linux build on a Steam Deck, and the Windows build on a real computer.

## Then, in this repository

- **Achievements:** one for each entry of `FEATS` in `src/ui/feats.ts`. The `id` is
  the API name, `name` and `note` are the texts, and `secret` means hidden. The app
  then needs a Steamworks library, and tells Steam when `createFeatLog` returns a
  new feat. Each one also needs an icon, locked and unlocked.
- **Cloud saves:** no code. In Steamworks, turn on Auto-Cloud for the file
  `saves/progress.json` in the app's own folder: `%APPDATA%/Ganymede` on Windows,
  `~/Library/Application Support/Ganymede` on macOS, `~/.config/Ganymede` on Linux.
- **Signing:** pass the certificates to `electron-packager` in
  `scripts/desktop.ts`. They come from the environment and never from the
  repository.
