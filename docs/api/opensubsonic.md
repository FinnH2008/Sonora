# OpenSubsonic API Compatibility (`/rest/*`)

## 1. Overview

Sonora implements an OpenSubsonic-compatible API mounted at `/rest/<method>` and `/rest/<method>.view` supporting both `GET` query parameters and `POST` (`application/x-www-form-urlencoded` or JSON body) requests, and returning either XML (`f=xml`, default), JSON (`f=json`), or JSONP (`f=jsonp&callback=...`).

## 2. Authentication & Error Codes

See [ADR 0003](../adr/0003-opensubsonic-apikey-auth.md) for the security rationale.

| OpenSubsonic Code | Meaning                                        | Sonora Trigger                                                                               |
| ----------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `0`               | Generic error                                  | Unhandled internal error                                                                     |
| `10`              | Required parameter is missing                  | Missing `id`, `query`, `type`, `name`, or `playlistId`                                       |
| `40`              | Wrong username or password                     | Invalid `apiKey`, invalid `u`+`p` credentials, or disabled account                           |
| `41`              | Token authentication not supported             | Request supplied legacy MD5 `t` and `s` parameters                                           |
| `50`              | User is not authorized for the given operation | Non-owner attempting to modify/delete another user's playlist or view another user's profile |
| `70`              | The requested data was not found               | Unknown artist, album, track, playlist, or cover art ID                                      |

## 3. Endpoint Mapping Table

| Category      | OpenSubsonic Endpoint       | Sonora Repository / Service Mapping                                                                                                                                                                                                      |
| ------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **System**    | `ping`                      | Returns empty `subsonic-response` with `status="ok"`, `version="1.16.1"`, `openSubsonic=true`                                                                                                                                            |
| **System**    | `getLicense`                | Returns `{ license: { valid: true, email: "agpl@sonora.local", licenseExpires: "2099-12-31T23:59:59.000Z" } }`                                                                                                                           |
| **System**    | `getOpenSubsonicExtensions` | Advertises `apiKeyAuthentication` (v1), `formPost` (v1), and `audioEffectPresets` (v1)                                                                                                                                                   |
| **Browsing**  | `getMusicFolders`           | Maps enabled `libraries` rows to `<musicFolder id="..." name="..." />`                                                                                                                                                                   |
| **Browsing**  | `getArtists`                | Groups `catalog.listArtists()` by initial uppercase character into `<artists><index name="A"><artist .../></index></artists>`                                                                                                            |
| **Browsing**  | `getArtist`                 | Maps `catalog.getArtistById(id)` + `catalog.listAlbumsForArtist(id)` to `<artist>` with nested `<album>` elements                                                                                                                        |
| **Browsing**  | `getAlbum`                  | Maps `catalog.getAlbumById(id)` + `catalog.listTracksForAlbum(id)` to `<album>` with nested `<song>` (`Child`) elements                                                                                                                  |
| **Browsing**  | `getSong`                   | Maps `catalog.getTrackById(id)` to `<song>` (`Child`)                                                                                                                                                                                    |
| **Lists**     | `getAlbumList2`             | Supports `type` = `alphabeticalByName`, `alphabeticalByArtist`, `newest`, `recent`, `frequent`, `starred`, `byYear`, `byGenre` with `size` and `offset`                                                                                  |
| **Search**    | `search3`                   | Queries `catalog.searchArtists`, `catalog.searchAlbums`, and FTS5 `catalog.searchTracks` with counts/offsets -> `<searchResult3>`                                                                                                        |
| **Playlists** | `getPlaylists`              | Maps `playlists.listAccessibleForUser(user.id)` to `<playlists><playlist .../></playlists>`                                                                                                                                              |
| **Playlists** | `getPlaylist`               | Maps `playlists.getPlaylistById(id)` and its ordered entries to `<playlist>` with `<entry>` (`Child`) children                                                                                                                           |
| **Playlists** | `createPlaylist`            | Creates a new playlist (`name`) or updates an existing playlist (`playlistId`) and appends `songId` parameters                                                                                                                           |
| **Playlists** | `updatePlaylist`            | Updates `name`, `comment` (`description`), `public` (`isPublic`), removes `songIndexToRemove`, and adds `songIdToAdd`                                                                                                                    |
| **Playlists** | `deletePlaylist`            | Deletes a playlist owned by the authenticated user                                                                                                                                                                                       |
| **Favorites** | `star` / `unstar`           | Stars or unstars `id` (track/album/artist), `albumId`, or `artistId` in `favorites`                                                                                                                                                      |
| **Favorites** | `getStarred2`               | Maps `favorites.listForUser(user.id)` to `<starred2>` with `artist`, `album`, and `song` arrays                                                                                                                                          |
| **Scrobble**  | `scrobble`                  | Records playback in `play_history` (`completed = submission !== false`)                                                                                                                                                                  |
| **Media**     | `stream`                    | Streams original audio (`format=raw` or `maxBitRate=0`), live transcodes (`opus`, `mp3`, `aac`), or renders audio effect presets (`?preset=<id>` or `?format=preset_<id>`) into a seekable cached file with HTTP `Range` (`206`) support |
| **Media**     | `download`                  | Streams the original audio file (or a server-rendered preset file when `?preset=<id>` is passed) with `Content-Disposition: attachment`                                                                                                  |
| **Media**     | `getCoverArt`               | Resolves album/track cover art (`size` mapped to `128`/`256`/`512`/`original`) from `COVER_CACHE_DIR`                                                                                                                                    |
| **Users**     | `getUser`                   | Returns `<user>` capabilities (`streamRole`, `downloadRole`, `playlistRole`, `adminRole`, `scrobblingEnabled`)                                                                                                                           |
