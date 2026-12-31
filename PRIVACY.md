# Aurora Lyrics Privacy Policy

**Last updated:** 31 December 2026

Aurora Lyrics is a browser extension for YouTube Music. This document explains what it does with your information.

The extension requires no account and runs no analytics. It uses information about the current track to find lyrics and animated covers. [Animated Artwork](#animated-artwork) is on by default. You can turn it off in Add-ons.

The [website](#this-website) uses Cloudflare Web Analytics. Makers can sign in with Discord to edit their public profiles.

## What we collect

Aurora Lyrics sends the current YouTube video ID to Aurora Community to find lyrics. Other providers may need the title, artist, album and duration. The Spicy Lyrics SDK also checks that a person is using the lyrics feature, as described under [What is transmitted, and to whom](#what-is-transmitted-and-to-whom).

When a community sync starts playing, the extension sends its upload ID to Aurora Community to count a view. This report contains no account, installation ID or other track metadata.

## Animated Artwork

On a fresh install, Animated Artwork is on by default. To stop these lookups, open **Aurora Lyrics → Add-ons → Animated Artwork** and turn it off.

When Aurora needs to find an animated cover, it sends the artist and album to `artwork.m8tec.top`. If no match is found and the release name matches the song title, Aurora may send the artist and song title to Apple's iTunes Search API at `itunes.apple.com` to find the album. It can then try the artwork search again with that album name.

When a cover is available, your browser requests the video playlist and clips from the media hosts listed in the artwork response and playlist. Those hosts and the search services receive your IP address with each request.

Aurora saves the artist, album, lookup time and result (an artwork URL or an empty result) in YouTube Music's local storage. It reuses matches for up to 30 days and misses for up to 7 days. Older entries can remain until replaced or cleared. Turning the add-on off leaves the cache in place. Clearing site data for `music.youtube.com` removes it along with other settings and data saved by that site.

## Artist logos and animated banners

Artist logos and animated banners are part of the optional Artist Profiles add-on and are on by default once you install it. To stop these lookups, turn off both **Artist logos** and **Animated banners** in its settings.

While either is on, opening an artist page sends the artist's name to Aurora Community, which looks for a logo and a banner video on Apple Music's public pages. If Aurora Community cannot search Apple's catalog, your browser sends the artist's name to Apple's iTunes Search API at `itunes.apple.com` and passes the matching artist IDs to Aurora Community. Aurora Community saves the result with the artist's name, and keeps a hash of your IP address for about two days to limit abuse. It does not save which artists you looked up. If one is found, your browser downloads it from Apple's image or video servers, which receive your IP address.

## YouTube comments

In fullscreen you can read a song's comments. When you open them, the extension asks YouTube for them with your YouTube Music session, the same way the YouTube Music page does. If you like a comment, reply or write your own, that goes straight to YouTube and is public under your YouTube channel. YouTube handles it under its own privacy policy.

Aurora does not receive, store or share the comments you read, like or write.

## Problem reports

Aurora does not automatically send crash reports. When you submit a problem report, the extension sends the add-on name and ID, extension version, selected issues, any message you wrote, a report ID and the time to Aurora Community.

On the website, choosing **Report in Discord** on an error page sends the diagnostic details shown there to Aurora Community and opens the Discord invite. The report includes the error and reference codes, action, page URL, time, browser information, language, window size and API address. **Copy diagnostics** only copies the information to your clipboard.

Aurora Community stores submitted reports with a hash of your IP address to limit abuse and forwards the reports to a Discord channel for review. Check links and messages for personal information or sign-in details before sending them.

## Community uploads

Using `/upload-ttml` in the Aurora Lyrics Discord server is optional. The bot sends your Discord user ID, display name, and avatar URL to the Aurora Community API along with the TTML file and track link. Approved uploads display your display name and avatar publicly in the lyrics panel, and may appear on a public maker profile with the aggregate views for each synced track. A maker may also sign in to add optional social links and choose a profile background; those details are public. Staff can remove an upload; ask in Discord if you want one taken down. Do not upload lyrics or a sync you do not have permission to share.

## Lyric requests

When you open the lyric request dialog, the extension checks whether the track has already been requested. It sends the Aurora Community API the YouTube video ID, track duration and type, lyric provider, timing quality, and a random ID generated in your browser. This status check happens before you confirm. It does not post a request.

If you send or support a request, the API records your vote with the video ID, time, a hash of the browser ID to prevent duplicate votes, and a hash of your IP address to limit abuse. The API can look up the track on YouTube. The Aurora Lyrics Discord server shows the track details, link, lyric availability and listener count. The public request does not show your name, browser ID or IP address.

## Community offsets

In the Sync tab you can share one lyric-timing offset for the current YouTube video and playback mode. Posting sends the YouTube video id, mode, offset value, and optional title, artist, and display name to the Aurora Community API. The display name is capped at 24 characters, defaults to Anonymous, and is shown publicly next to the offset; it is not verified and creates no account. The API stores the offset and a salted hash of a random owner token. The raw owner token is returned once and kept only in your browser's localStorage so this browser can Undo the post. A shared offset is public and is applied to other listeners' tracks when they load the same video.

Anyone can report a shared offset from the extension. A report sends the offset id, an optional reason you type, and a salted SHA-256 hash of your IP address to the Aurora Community API; the raw IP is not stored. The report is mirrored into the Aurora Lyrics Discord moderation channel with the offset's public details (track, mode, value, display name, and id) so a moderator can Keep or Delete it. Discord receives that message, as it would any message in that server. Keep leaves the offset active; Delete removes it.

## What is stored on your device

Aurora Lyrics stores data locally with `chrome.storage.local` and with the YouTube Music page's localStorage. It never uses `chrome.storage.sync`.

`chrome.storage.local` holds:

- Your add-on settings and preferences, including YouTube Music player preferences.
- A cache of fetched lyrics, so tracks you have already played do not need to be looked up again.
- Any TTML lyric files you import, saved per track.
- The public display name, Discord avatar, and public profile URL of a signed-in maker, so the offset form can show who is posting and link to their profile. The avatar is not uploaded with the offset.

The YouTube Music page's localStorage holds:

- A random ID for lyric requests and the last known listener count for tracks you supported.
- The optional community-offset display name, so you do not have to retype it.
- The owner token for an offset you posted, so Undo works after a reload.
- Per-video offset values and fullscreen layout/rating choices.
- Song notes saved with the Song Notes add-on in 1.13.2 or earlier. The add-on is gone and Aurora no longer reads them. They stay until you clear the site's data.
- [Animated Artwork](#animated-artwork) search results and lookup times.

The Spicy SDK frame's own localStorage keeps its six-hour verification pass, so the human check is not repeated for every song. The pass is scoped to the Spicy frame's origin and the current browser/network; Aurora does not read it. The frame deletes an expired pass the next time it loads, and clearing that site's data removes it immediately; Spicy's [SDK Privacy Notice](https://developers.spicylyrics.org/privacy/sdk) explains the pass and its lifetime. Cloudflare Turnstile may also store and read its own data in the frame under [Cloudflare's Turnstile privacy policy](https://www.cloudflare.com/turnstile-privacy-policy/).

When you undo a shared offset, the extension sends its owner token to Aurora Community to verify that you posted it. Uninstalling the extension removes its extension storage. Data saved by websites can remain until you clear it in your browser's site settings.

## What is transmitted, and to whom

Your browser sends requests to the following services as you use the features described here. Each service can see your IP address when it receives a request from your browser.

| Service | Purpose |
| --- | --- |
| `api.spicylyrics.org` | Spicy Lyrics sync/search API, called by the SDK frame |
| `fhost.sdkcompanion.spicylyrics.org` | Spicy SDK session endpoint and verification frame; Cloudflare Turnstile human check |
| Cloudflare Turnstile | Human-check challenge inside the Spicy SDK frame |
| `unison.boidu.dev` | Synced lyrics |
| `lrclib.net` | Synced lyrics |
| `api.aurora-lyrics.com` | Aurora Community TTML, offsets, artist logo and banner lookups, profiles, uploads, lyric requests, reports and view counts |
| `artwork.m8tec.top` | Animated cover search by artist and album |
| `itunes.apple.com` | Album lookup by artist and song title when the artwork search needs a fallback, and artist lookup by name for artist logos |
| `*.mzstatic.com` | Artist logo images from Apple, when artist logos are on |
| `mvod.itunes.apple.com` | Artist banner videos from Apple, when animated banners are on |
| Artwork media hosts | Playlists and video clips for animated covers |
| `discord.com` | Optional maker sign-in and delivery of submitted reports by Aurora Community |
| `cdn.discordapp.com` | Community uploader and maker avatars |
| `raw.githubusercontent.com` | Update check (release notes only) |

The Spicy Lyrics SDK is run by Spicy Lyrics. Its verification frame receives your IP address and technical details of your browser and connection, and passes them to Cloudflare Turnstile to check that a person is using the lyrics feature. The SDK keeps the short-lived session in page memory and hands it to its frame; Aurora does not store it. Spicy's [SDK Privacy Notice](https://developers.spicylyrics.org/privacy/sdk) explains what Spicy and Cloudflare process, why, and your rights, and applies to this SDK/Turnstile check. The SDK JavaScript is bundled inside Aurora Lyrics; its verification frame and session endpoint are remote.

The lyrics and artwork services have their own privacy policies. Aurora Community counts plays of each sync, not unique listeners. When community credits display a Discord avatar, your browser requests that image from Discord.

The extension checks GitHub for release notes without sending track metadata. It includes the lyrics typeface in the extension package.

## Data handled by the extension

For Chrome Web Store disclosure, the extension handles these categories:

- **Website content** includes the video ID, title, artist, album and duration read from YouTube Music. Aurora uses these details to find lyrics and artwork, match offsets and handle lyric requests.
- **Profile details** include a signed-in maker's public display name, avatar and profile URL. The extension saves these locally for the offset form. A display name is optional when posting an offset.
- **Activity and submissions** include sync view counts, lyric requests, shared offsets and problem reports as described above.
- **YouTube comments** are shown in fullscreen when you open them. Likes and comments you post go only to YouTube.
- **Local storage** includes add-on settings, player preferences, cached lyrics and artwork results, imported TTML files and fullscreen choices.

The Spicy Lyrics SDK's verification frame also processes your IP address and
technical details of your browser and connection, and passes them to Cloudflare
Turnstile for the human check. Aurora does not receive those details; Spicy and
Cloudflare handle them under the [SDK Privacy Notice](https://developers.spicylyrics.org/privacy/sdk).
No health, financial, authentication, personal-communications, location, or web
history data is collected.

## This website

Public pages use [Cloudflare Web Analytics](https://developers.cloudflare.com/web-analytics/) to measure visits, referring sites and page performance without analytics cookies. The site excludes community profile pages, submission pages, error pages and embedded lyric previews from this beacon.

When you click a Chrome Web Store install link, the website sends a separate request to our Cloudflare Worker. We count clicks using Cloudflare Workers Logs. The site logs the event name and button placement. Automatic request logging is disabled. A click does not tell us whether you installed the extension.

For details about sending diagnostics from a website error page, see [Problem reports](#problem-reports).

The homepage demo requests public lyrics from Aurora Community and cover art from YouTube. Choosing sound loads the YouTube player, which may use cookies.

A community profile page fetches the public maker profile from the Aurora Community API;
that request carries no account or persistent identifier. Profile avatars, banners and avatar
decorations load from `cdn.discordapp.com`, which receives your IP address
when your browser requests an image. Aurora caches the Discord image identifiers
for these profiles. Banners and avatar decorations are public by default.
Makers can turn either off in the Appearance tab of Edit profile.

If you are a maker with an approved community upload, you may optionally sign in
with Discord to edit your profile. During sign-in, the Aurora Community API
receives your Discord user id, display name, and avatar. It stores that id,
name, and avatar, plus the social links and background you choose, so it can
render your public profile. The sign-in session is stored as a token in this
browser's `localStorage`; it is not a cookie and is sent only to the Aurora
Community API for profile requests, not to Discord or other services. You can
clear it by signing out or clearing site data. Signing in is not required to
read any profile.

One panel on the home page lists who is online in the community Discord. When
that panel comes close to the viewport, the page asks `discord.com` for the
server's public widget data, and the avatars it draws come from
`cdn.discordapp.com`. Discord therefore sees that request and the IP address it
came from. Nothing travels the other way: no account, no identifier, and no
record of what you clicked. If you never scroll as far as the panel, the
request is never made.

## What we do NOT do

- No analytics or tracking pixels in the extension.
- No advertising.
- No sale of personal information.
- No reading of your browsing history, bookmarks, or other tabs.
- No access to any site other than `music.youtube.com`, the Aurora Lyrics website for the optional maker identity handoff, and the services listed above.

## Permissions, and why each is needed

- **`storage`:** saves your settings, player preferences, lyric cache, imported TTML, and maker identity locally on your device.
- **Host permissions:** allow the extension to request lyrics and track metadata from the services listed above, and to run on YouTube Music.

## Limited Use

Aurora Lyrics uses track information to display synced lyrics and related player features, including animated covers. It does not sell that information, use it for advertising, or share it outside the services and purposes described in this policy, except where the law requires it. The Spicy SDK's verification frame processes the IP address and technical details described above for its human check under the [SDK Privacy Notice](https://developers.spicylyrics.org/privacy/sdk). This use follows the Chrome Web Store User Data Policy, including the Limited Use requirements.

## Children

Aurora Lyrics is not directed at children under 13.

## Changes

If this policy changes, the "last updated" date above will change with it.

## Contact

For privacy questions, use the email listed on the [official privacy page](https://aurora-lyrics.com/privacy/). For general help, join the [Discord](https://discord.gg/aPMnHWmP4K).
