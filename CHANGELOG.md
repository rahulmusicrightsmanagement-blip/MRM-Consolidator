# MRM changelog

## 3.12.0 – 2026-12-30 (minor)
- Songs saved to the LNV move below the ones still to do, song wise and album wise (inside an album too); counts of songs checked, versions checked, added songs and not our client in both lists, both stages

## 3.11.1 – 2026-12-29 (patch)
- Any cell can be left blank by hand (Keep blank) – never a title or ISRC; Instrumental: composer, lyricist and language can stay empty

## 3.11.0 – 2026-12-29 (minor)
- LNV vs IPRS: Album wise too – list, Bulk edit and Copy details across an album; Type of Work and Work type there; react-router updated

## 3.10.1 – 2026-12-29 (patch)
- Bulk edit and Copy details of an album: field names in the preview no longer break in the middle of a word

## 3.10.0 – 2026-12-29 (minor)
- Map to another song and Also a version of on every Other version: recordings beside no LNV row and songs added by hand too

## 3.9.4 – 2026-12-29 (patch)
- Album wise: each song's colour is only on its heading and outer border; the inside is plain again

## 3.9.3 – 2026-12-29 (patch)
- Bulk edit and Copy details of an album open again where they were left when closed without saving; Clear all starts again

## 3.9.2 – 2026-12-29 (patch)
- Bulk edit of an album first asks which song to copy the details from and shows them as the new values (each can be changed), then the songs to change, then the preview; round ticks are round

## 3.9.1 – 2026-12-29 (patch)
- Album wise: each song has a pastel colour of its own (yellow, pink, purple, blue, orange, teal), shared by its To check, Original and Other version, in light and dark mode

## 3.9.0 – 2026-12-29 (minor)
- Muso vs LNV album wise: songs listed by song or by album (remembered per client), every song of an album on one page, bulk edit of language, composer, lyricist, publisher, work type and type of work, and Copy details from one song into other songs and versions of the album with a live preview; Also a version of picks the album first

## 3.8.0 – 2026-12-28 (minor)
- The same ISRC in Original and Other version: listed before the stage 1 LNV is downloaded (check the song, or proceed with the same ISRC – then never listed again), and the song's preview is not ready to save until it is checked and confirmed

## 3.7.0 – 2026-12-28 (minor)
- Names typed by the reviewer are never replaced by the IPI / CAE list's name in Original / Other version (only the uploaded files' names are); saving a song asks to recheck the Other versions with the Original's ISRC: move to Original as an alternate title, or keep with the same ISRC

## 3.6.0 – 2026-12-28 (minor)
- Create new metadata from one ISRC, in both stages: an ISRC cell with several ISRCs has a three-dot button – pick the ISRC, then Edit, Search or Create new metadata; the popup is filled from the song and the web, every field editable, and goes to Original, Other version, Also a version of, Not our client, Delete or Check details later; the ISRC then leaves its old cell, the others stay

## 3.5.3 – 2026-12-24 (patch)
- Verify step of the IPRS report: reads the downloaded LNV's own columns (no more false errors), 0.6 s and 150 MB instead of 43 s and 6 GB; wrong values sent to a report are refused, not a server error

## 3.5.2 – 2026-12-24 (patch)
- Alternative work name and Alternate Film / album: the Keep dropdown offers the Muso song's own name and the Original's

## 3.5.1 – 2026-12-24 (patch)
- Searched on the web popup: two sections, ISRC and Spotify, each with its count

## 3.5.0 – 2026-12-24 (minor)
- Web search asks Spotify's API (keys in .env): a Spotify link shows its exact ISRC, an ISRC its first album on Spotify

## 3.4.0 – 2026-12-24 (minor)
- Search icon beside every ISRC and Spotify link: that recording looked up on the web (Deezer, MusicBrainz, Spotify, Apple Music) in a popup that moves, sizes and minimises to a yellow search mark; kept in the browser until the song is saved

## 3.3.3 – 2026-12-23 (patch)
- Version set to 3.3.3 (same features as 3.3.2)

## 3.3.2 – 2026-12-23 (patch)
- Not our client moves the song out of the LNV at once – no confirmation

## 3.3.1 – 2026-12-23 (patch)
- Names typed by hand (singer, composer, lyricist, publisher) are kept as typed – the IPI / CAE list only suggests; uploaded LNV, Muso and IPRS names still take the list's name

## 3.3.0 – 2026-12-23 (minor)
- Match on moved beside Copy details – orders a song's matches (and Copy details) by ISRC, song name …, both stages; Where does it go? gets New row to LNV, Also a version of, Map to another song as buttons (no Not this song) and Not our client – out of the LNV, a Not our client sheet in the download, a Not our client tab at the top

## 3.2.0 – 2026-12-22 (minor)
- Match on filter in Review songs: ISRC, Song name, Movie name, Composer, Lyricist, Singer, Label, Year – compared with the main version; fixed: ISRC match counted every song, filtered list still showed name/ISRC questions, counts did not follow the list

## 3.1.9 – 2026-12-21 (patch)
- Bad or broken requests now get a clear error instead of a server crash (users, IPRS answers, societies, report dates, tasks, decisions, master edits)

## 3.1.8 – 2026-12-21 (patch)
- IPRS upload written the LNV way (Bolo Har Har Har, not BOLO HAR HAR HAR); an alternate title spelt another way is not added again; Stage 2 LNV vs IPRS open to members

## 3.1.7 – 2026-12-19 (patch)
- Version set to 3.1.7 (same features as 3.1.6: Keep both rows + pencil on LNV values in LNV duplicates)

## 3.1.6 – 2026-12-19 (patch)
- LNV duplicates questions: Keep both rows, and a pencil on every LNV value to correct it right there

## 3.1.5 – 2026-12-19 (patch)
- Stage 1 Other questions: no more 'Same ISRC on two LNV rows' questions – the ISRC is settled while checking the song

## 3.1.4 – 2026-12-19 (patch)
- Users moved from the profile menu to the sidebar (admins); swatantra.goongoonalo@gmail.com is the super admin, the former super admin is now an admin

## 3.1.3 – 2026-12-19 (patch)
- Section explanations behind the i next to each heading (both stages); Stage 2 (LNV vs IPRS) open to admins only while it is built (MRM_STAGE2_ADMIN_ONLY)

## 3.1.2 – 2026-12-19 (patch)
- Copy details: untick a cell to keep that version's value (per field, per version); the i button explains every step with an example; both stages

## 3.1.1 – 2026-12-19 (patch)
- Copy details works while matches are still in To check – they can be pasted into too; button moved to the To check (and Other version) heading, opens with the Original picked and the matches ticked; both stages

## 3.1.0 – 2026-12-19 (minor)
- Type all details: Language / Type of Work / Work type dropdowns, Credits with roles (IPI / CAE suggest, Joshua ID, shares 25-25-50, mechanical = performance); Copy details between versions of a song; songs added today; both Muso vs LNV and LNV vs IPRS; clients list text wraps

## 3.0.4 – 2026-12-18 (patch)
- LNV vs IPRS: ISRC check row removed, its notes shown in the ISRC row only when different; client share hint reads client IPRS x% · LNV y%

## 3.0.3 – 2026-12-18 (patch)
- LNV vs IPRS: shares, client status, general status and purpose editable; shares must total 100% and sync to the names

## 3.0.2 – 2026-12-18 (patch)
- LNV vs IPRS: the ⋯ menu downloads the stage 2 LNV instead of the final LNV

## 3.0.1 – 2026-12-18 (patch)
- LNV vs IPRS (step 3) gets Muso vs LNV's tools: song list lock/resize, sorting and filters, Saved to the LNV, Undo, drag + top scroll bar, a pencil on every cell, Preview in LNV

## 3.0.0 – 2026-12-18 (major)
- LNV vs IPRS (stage 2) song by song like Muso vs LNV: the stage 1 LNV's Original and versions with the IPRS works beside them (Original, Other version, New row, Map, Not the client's); tunecode / ISRC checks, shares 25-25-50, Client and General status; asks for alternate title / album, new ISRCs, CAEs (LNV and IPI list) and works the LNV lacks; final LNV from these answers

## 2.7.0 – 2026-12-17 (minor)
- Faster: a client is prepared as soon as it is assigned, so it opens at once; saving and waiting for others ask the server much less; when the database server does not answer the app says so, keeps trying and opens by itself

## 2.6.0 – 2026-12-16 (minor)
- Assign a client from the list of users (admin, up to 3 people); only they and the admins see it; several people on one client: a song somebody has open shows who is working on it, and nobody's work is written over

## 2.5.18 – 2026-12-14 (patch)
- Added by you songs: pencil edit on each field, in the Other version / Original column and on the Added by you card

## 2.5.17 – 2026-12-14 (patch)
- Add a song: typed songs go into Original or Other version (with kind), shown there as “Added by <name>” and in Added by you; CAE / IPI optional; popups close back to the popup they came from; changes not saved are asked about on leaving and kept 24 hours

## 2.5.16 – 2026-12-11 (patch)
- Add a song: tick several songs; Add to the song (to check) or Create new row; popup stays open

## 2.5.15 – 2026-12-11 (patch)
- Link to songs Not in the LNV / New row too; a song Not in the LNV can be linked to other songs

## 2.5.14 – 2026-12-11 (patch)
- Alternate names editable everywhere; Add a song finds own versions and new-row songs by title or ISRC; link a match to several songs (Orginal Title with |)

## 2.5.13 – 2026-12-09 (patch)
- Review songs: a match sent to a new row or mapped to another song stays answered and shows where it went; the song stays until completed; those rows are in the stage 1 preview and downloads

## 2.5.12 – 2026-12-09 (patch)
- Which songs: Not started and Partly checked without the dash in front

## 2.5.11 – 2026-12-09 (patch)
- Order filters Left to check 1 / 2, Least / Most left to check; Completed shows songs and versions (also on the clients list); filters apply at once; Duration row (mm:ss, editable) after Language; Publisher no longer blank on new rows in the LNV download; sidebar stages fold (shut by default)

## 2.5.10 – 2026-12-08 (patch)
- Review songs (step 2) no longer fails with error 500 for a client with a song sent to a new row from its LNV rows and a recording mapped to another song (Mithoon)

## 2.5.9 – 2026-12-08 (patch)
- Review songs: Alternative work name editable on new rows in Original / Other version; new Alternate Film / album row (auto-filled with the film/album not kept, editable) – downloads get an Alternate Movie Name column after Movie Name

## 2.5.8 – 2026-12-05 (patch)
- Main site stuck on an old version: open pages offer a Reload when the server runs a newer version, the page itself is never cached, the Docker start waits for a busy database instead of stopping, and scripts/deploy.sh says when a build failed or the server's copy is not on main

## 2.5.7 – 2026-12-05 (patch)
- Release of 2.5.6 to the main site: Language, Type of Work and Work type rows in Review songs, their shared lists and the stage 1 LNV columns
- Server stuck on an old version after git pull: every `docker compose up` now rebuilds the image; scripts/deploy.sh pulls, rebuilds and checks the version running (error + logs when it is not the one pulled); the logs' first line names the version

## 2.5.6 – 2026-12-04 (patch)
- Review songs: Language, Type of Work and Work type rows after Link – each a dropdown with a search box (Indian languages; Film Song … Channel ID; Vocals, Instrumental), a value the list lacks added for every user; the Original's picked in What the Original keeps, other versions start with their LNV row's and are compared with it; in the song preview, the download preview and every stage 1 LNV

## 2.5.5 – 2026-12-03 (patch)
- Database not answering: an error after 10 s instead of endless loading

## 2.5.4 – 2026-12-03 (patch)
- Which songs: Completed today – the songs saved to the LNV today

## 2.5.3 – 2026-12-03 (patch)
- Every download writes names "Raju Singh" (not RAJU SINGH / RAJU Singh): Singer, Composer, Lyricist, Publisher, Label in the LNV files, Excel lists and the merged Excel; initials and company letters (KK, AR, TV, UTV) stay; titles and films as the LNV has them

## 2.5.2 – 2026-12-03 (patch)
- Every popup opens over a blurred page (song in the LNV, What the Original keeps, confirmations, What's new, drawers); their explanations sit behind an "i"

## 2.5.1 – 2026-12-03 (patch)
- Download preview: the number of cells in each colour beside the colour key; hover a colour to see its count column by column (ISRC, Singer …); extra explanations moved behind an "i" (shown on hover); the preview opens over a blurred page on 80% of the screen

## 2.5.0 – 2026-12-02 (minor)
- What the Original keeps shows the value edited on the LNV row before it went into Original – picked, kept in the preview and the file

## 2.4.0 – 2026-12-02 (minor)
- Edits made in To check are kept per LNV row: a title typed for one row no longer becomes the song's other rows' title (Keep LNV keeps each row's own); the Original keeps every link of the song (its rows' and Muso's: Spotify ID, YouTube, Website1/2); the stage 1 LNV preview shows each cell in the file's colours with what each colour means (also at the top of MRM changes); every checked song's ISRC is in the stage 1 LNV

## 2.3.2 – 2026-12-02 (patch)
- Any field can be left blank – neither the LNV's value, Muso's nor a typed one: Leave it blank in every Keep list (and in What the Original keeps), or empty the box and keep it; the downloaded LNV has that cell empty (a person's whole slot with CAE, role and shares) and nothing fills it

## 2.3.1 – 2026-12-02 (patch)
- Customise: the IPI list suggestions find a name from any word of it as it is typed – Joshua finds Joshua Rajinder Singh Panesar, Joshua Rajendra too; a word written so comes before one that only sounds like it

## 2.3.0 – 2026-12-02 (minor)
- Customise: names typed for singer, composer, lyricist or publisher are looked up in the IPI list – Did you mean the member (PA name, IPI, every PP name), then similar names; picking one puts in the PA name. A song checked through but not saved shows its preview again before another song opens: Save to LNV completes it and goes on; stage 1 LNV: the ISRC column filled with the ISRC the LNV kept only in its IPRS columns (the details were missing), a Completed songs download, and a preview of every row of the file – completed, checked or every row, songs or albums A–Z – before downloading it

## 2.2.2 – 2026-12-01 (patch)
- Downloaded LNV follows the LNV Final Format: its 1400 columns in its order with Orginal Title (the song's Original) and Track version (Original, Lofi, Remix …) after Movie Name; Checked as, row in the uploaded LNV, main version, Original Work and Remark on a new MRM details sheet; every value, link, colour, width and formula kept in its column

## 2.2.1 – 2026-12-01 (patch)
- Review songs: To check shows the LNV's own values (pencil edits the LNV row, no Muso line); x/8 match chip with the fields on hover/click; main version gets Original / Other version / Delete; Other version asks the kind first, kinds added for everyone (never twice); Other version without the main version, LNV row and Muso recording one column; Original shown once, the rest marked Alternative title; preview Version column; close X on What the Original keeps; filters wrap in a narrow song list

## 2.2.0 – 2026-11-30 (minor)
- Review songs: pick what the Original keeps (Muso or LNV) and compare the rest with it; version type dropdown (Lofi, Remix, Remake, Male, Female…); bigger compare area; steps at the top right; lock + width of the song list and sidebar in the ⋯ menu

## 2.1.2 – 2026-11-30 (patch)
- Review songs: the stage bar (Mark as completed, Download stage 1 LNV) is in the ⋯ menu too – more room for the songs

## 2.1.1 – 2026-11-30 (patch)
- Review songs: the summary under the tabs is now a ⋯ menu at the end of the tabs – the songs get that room

## 2.1.0 – 2026-11-30 (minor)
- Review songs: Hide summary button (or H) folds the lists, Download Excel, progress and last updated song for more room

## 2.0.2 – 2026-11-30 (patch)
- Fits laptop screens: text, buttons and the sidebar shrink on desktops smaller than 1600x900 (e.g. 1366x768)

## 2.0.1 – 2026-11-30 (patch)
- Fixed HTTP 500 when opening a client in Docker: the uploads folder is no longer created as root

## 2.0.0 – 2026-11-28 (major)
- Step 2 song mapping rebuilt: To check against the main version, Original (first = the row, others its alternative titles), Other version (own row), Delete; preview in LNV, Save to LNV marks a song completed

## 1.8.2 – 2026-11-28 (patch)
- Download stage 1 LNV holds only the songs checked in step 2 (Checked songs), or the whole LNV (Every row); the serial number (SN) is 1, 2, 3 … in the file's order, the old row number stays in Row in the uploaded LNV; Mark as completed keeps every row for LNV vs IPRS

## 1.8.1 – 2026-11-28 (patch)
- Every Excel list can be downloaded, an empty one too; the stage 1 LNV has every song checked in step 2 – a version checked beside no LNV row gets its row even while its song is not answered – with a Checked as column (Exact match, Possible match, Other version, New row, Typed by you); checked versions are in the Excel lists (Checked matches, Left to check, their section)

## 1.8.0 – 2026-11-28 (minor)
- Matching rebuilt, the ISRC first: the main version's ISRC is an exact match whatever the title or singer (the singer shown beside it), one row in the LNV – its title and every value chosen from Muso, any of its LNV rows or typed, the other titles in Alternate Work with a | between them, its rows' ISRCs in its ISRC cell; three buttons under every match – Exact match, Possible match, Other version – check it where it is or move it (asked first), checked and still editable; Other version section beside Exact and Possible; Possible match and Other version in one table, each Muso recording next to its LNV row (X or Y scroll), a correction to that recording offered to the LNV row too, one row in the LNV; the download puts the possible matches right under the exact one and the other versions after, the main version's title beside each; Muso and LNV stage names (PP) go into the LNV as the IPI / CAE list's real names (PA); Match on filter: ISRC match, Singer match, Production match, with counts

## 1.7.0 – 2026-11-25 (minor)
- Alternative work name filled by itself (the LNV's or Muso's name that is not kept, editable); every ISRC of a song in one cell with a pipe, each once; the complete release date from Muso beside the LNV's release year; Muso data editable like the LNV's (the file's value stays and can be put back) and links editable on both sides; a song's matches stay on screen until every one is answered – one turned down is marked Not a match and can be put back, the song leaves Left to check after the last; Last updated song with date, time, name and Continue, on the step and the client list; Left to check, Partly checked and All checked on every song and match, as filters, progress bar and a Song status Excel; downloads a fraction of the size (5.3 MB to 0.9 MB) with every value, formula, colour and link kept – links, colour rules and notes now move with their rows; checked answers, uploads and file names, content security policy, admin sign-in page closed

## 1.6.1 – 2026-11-23 (patch)
- Not in the LNV: Map to existing ISRC / song (exact and possible matches of the Muso list and the LNV list) beside Not the client's, with a Remark dropdown saying why; the remarks are one list for every user, added and edited in the new Settings page; the LNV gets a Remark column at its end with the very words of the dropdown; a mapped song always gets its own LNV row naming the row it was mapped to, also a cover of the same name and film a medley, and while that match is not checked yet; sidebar: the icon pointed at is the one opened (its items moved up as it opened, so the click went to the item below)

## 1.6.0 – 2026-11-23 (minor)
- Rest the pointer 5 seconds on a button, mark or label for a two-line explanation; the title is changed right in the Title row (its own row is gone); every list downloads as Excel (exact matches, possible matches, left to check, checked, Not in the LNV, needs an answer, New row, Deleted songs, Only in the LNV, or all in one file); Add a song to a song – chosen from the sheet (exact, possible, not in the LNV) or typed with every LNV field; Undo section: each song's changes, undone one by one or together; counts in step: one tick moves one match from to check to checked, and one wrong LNV row can be turned down by itself; What's new box, opened once per version and from the version number

## 1.5.1 – 2026-11-23 (patch)
- Possible matches as two tables of equal columns, scrolled across by default like the exact matches: the Muso versions against the main version, then the LNV rows against the main version (Y scroll keeps the cards); a Delete song button of its own on every match, no longer inside Not a match, saying which LNV rows its matches leave; the counts are in the list dropdown only (Songs with exact and possible, Not in the LNV, New row, Deleted songs) in place of the count cards; How it adds up counts new rows and deleted songs too

## 1.5.0 – 2026-11-21 (minor)
- New IPI / CAE list section: upload the society's member list (updated with every new upload) – every singer, composer, lyricist and publisher in Muso vs LNV is looked up in it and shown under the member's PA name (RK as Ram Krishna; LNV names by their CAE number), with an IPI List choice beside LNV, Muso and Customise in each field's dropdown, and the stage 1 LNV takes the PA names; New row and Deleted songs lists beside Songs and Not in the LNV – songs sent to a new row or deleted (Delete in Songs and in Not in the LNV) map back to their exact or possible match; possible matches scroll one below another (Y) or side by side (X)

## 1.4.1 – 2026-11-20 (patch)
- Every field's pencil and Keep button sit at the same place in each cell; only the pencil opens the box to type (ready to type, with ✓ and ✕), clicking the value no longer does

## 1.4.0 – 2026-11-20 (minor)
- Sidebar and song list close by themselves (open on hover) with a lock to keep them open; steps strip on top removed; sidebar shows two stages – Muso vs LNV marked completed, LNV vs IPRS starting again with the stage 2 LNV (extracted or uploaded); straight to the check once both files are in (Add client and LNV vs IPRS); larger review screen; new logo and favicon

## 1.3.2 – 2026-11-20 (patch)
- Customise in a possible match: clicking its pencil (or the Customise choice) opens the box to type the value right there, already filled in; clicking it again edits a typed value

## 1.3.1 – 2026-11-20 (patch)
- Step 2 gets a Completed button and its LNV (stage 1) downloads A–Z by song or by album; new LNV vs IPRS page lists the clients with Muso vs LNV completed – their stage 2 LNV (step 2's result, or a corrected one uploaded) is checked against the IPRS report, which is no longer asked for when a client is added; every field has a pencil to edit it in place and the dropdowns say what the LNV keeps: LNV, Muso or Customised

## 1.3.0 – 2026-11-20 (minor)
- Download the LNV from Saved to the LNV works (saves waiting changes first, shows Preparing…, never leaves the page); every field of an exact or possible match can be kept from the LNV, taken from Muso or typed (Publisher too), with a Link row for Spotify or any link the LNV or Muso has; Not in the LNV songs can be mapped to an exact or possible match – as the same song (linked to its LNV row) or as a version; Exact / Possible / Not in the LNV counts on top; every dropdown redesigned

## 1.2.0 – 2026-11-18 (minor)
- The downloaded LNV comes in alphabetical order with each song's rows together under its main version, plus columns for the main version's row, its title, and each row's number in the uploaded LNV

## 1.1.8 – 2026-11-18 (patch)
- Exact and possible matches listed in LNV row order, lowest row first

## 1.1.7 – 2026-11-18 (patch)
- No more duplicate cards: one card per LNV row with every Muso recording matched to it (their differing values offered side by side), LNV rows with the very same data shown together as LNV rows 468, 475, and a note when a possible match's row is already an exact match

## 1.1.6 – 2026-11-18 (patch)
- New favicon: the music note on the app's green with a mint tick, plus PNG and home-screen icons

## 1.1.5 – 2026-11-18 (patch)
- The exact matches scroll across by holding the mouse and dragging, with the left and right arrow keys, or with the arrow buttons

## 1.1.4 – 2026-11-18 (patch)
- The version is shown at the bottom left of the sidebar, above the profile name

## 1.1.3 – 2026-11-18 (patch)
- One line above the song list says how the numbers add up: Muso songs, matched under song names, not in the LNV, still to answer, to check, other questions

## 1.1.2 – 2026-11-18 (patch)
- The Yes, exact match and Yes, same song ticks moved to the bottom of each match, all in one line, with Not a match under them; Muso-or-LNV choices line up the same way

## 1.1.1 – 2026-11-18 (patch)
- The main version no longer stays frozen on top of a song – it scrolls with the page

## 1.1.0 – 2026-11-18 (minor)
- Step 2 regrouped by song name: Songs and Not in the LNV lists; each song shows its main version frozen on top, exact matches side by side with a tick and a title each, possible matches one below another with Muso-or-LNV value picks; changes save by themselves or with Save; Not a match sends a song to a new row or maps it; sort and filter the list

## 1.0.1 – 2026-11-18 (patch)
- Search in the Exact / Possible / Not in the LNV tab looks only in that tab

## 1.0.0 – 2026-11-18 (major)
- New look for newcomers: larger text everywhere, a how-it-works guide on each screen, details in a big popup (80% of the screen, page blurred, ← → between versions and LNV rows); step 2 reads top down – main version, the LNV rows that may be it with their row numbers, the other Muso versions – and a Titles part to choose each recording's LNV title (same as main, Muso, LNV, typed) or map it, alone or with all its versions, to a song the app matched exactly

## 0.43.1 – 2026-11-16 (patch)
- Merged main into version-2 (kept this branch's screens); the LNV's release date, website and Spotify ID columns are now read

## 0.43.0 – 2026-11-07 (minor)
- Each song now shows how it goes into the LNV (every recording → its LNV row), and a 1-2-3 guide at the top says what to do next

## 0.42.0 – 2026-11-07 (minor)
- Muso & LNV: one LNV row per recording – a song links only through its own recording (never to two singers' versions at once), singer/language versions (Aakanksha Version, Bhojpuri Version) are versions, two different version tags never match (Chill/Stutter, Lofi Mix/L3AD LoFi Mix), covers that took the film song's row get their own row naming it, one ISRC on a song and its lofi is a wrong ISRC not a duplicate, songs of versions only are in the LNV when their recording is

## 0.41.0 – 2026-11-07 (minor)
- Muso & LNV: smarter matching (Lalit/Lalitraj-type names, Jeet-Pritam, producers and engineers Muso lists as writers set aside, royalty administrators like Royalty Network and Muserk not counted as publishers, later online release year no longer a mismatch, film subtitles and (From "Film") titles match); fixed a song losing its own LNV row to a re-release; same-recording matches come pre-selected to confirm; songs saved as new that the LNV already has are flagged 'Check again'

## 0.40.1 – 2026-11-03 (patch)
- Saved is now its own tab above the list: every saved answer (yours and the app's), what it puts into the LNV, filters, search, Open and Undo

## 0.40.0 – 2026-11-03 (minor)
- Muso & LNV: two-stage matching (1 recording: title, album, ISRC, year · 2 work: title, album, writers, publisher – both = exact, one = possible); the matched recording is the original and every other recording gets its own LNV row naming it; choose the LNV or Muso value where they differ; new Saved tab listing every saved answer and what it puts into the LNV; saving no longer flips back

## 0.39.2 – 2026-11-03 (patch)
- One case per song with all its recordings (a song was split into several cases); a lofi or remix row the LNV has is never asked as the song itself, only checked under versions already in the LNV

## 0.39.1 – 2026-11-03 (patch)
- Fixed songs showing in the wrong tab and twice (two Muso songs with one ISRC shared an id), and versions already in the LNV showing under songs they don't belong to; the version check now shows the recording that has the LNV row's ISRC

## 0.39.0 – 2026-11-02 (minor)
- New matching rule: one Muso recording against one LNV row; Exact = same credits (title, version, album, writers, publisher) and same ISRC, linked by the app; Possible = only one of the two, you decide; neither = not in the LNV

## 0.38.0 – 2026-11-02 (minor)
- Possible match needs something in common (same ISRC, or the same title plus a shared writer besides the client or the same publisher); versions already in the LNV are shown beside their LNV row to check, with Right / Not this version

## 0.37.1 – 2026-11-02 (patch)
- Exact match now counts the same company under another name (Saregama India / Saregama US) and a shared ISRC; Possible only holds songs with the same ISRC or the same title with credits a little different; the rest go to Not in the LNV

## 0.37.0 – 2026-11-02 (minor)
- Song versions (remix, lofi, sad …) become their own LNV rows with Original Work and Original Movie / Album columns; only the original maps to the matched LNV row; a version's ISRC no longer fills the original's row

## 0.36.1 – 2026-10-31 (patch)
- LNV vs IPRS page made cleaner: repeated numbers and long text removed, extra details fold away, Accept strong asks first

## 0.36.0 – 2026-10-31 (minor)
- Muso & LNV and LNV vs IPRS: click an LNV row to see all three files, search looks through every song, the app remembers your place, keyboard help; fixed stale counts, slow downloads with no feedback, cut-off step text, and added a warning before sending lists to IPRS

## 0.35.1 – 2026-10-31 (patch)
- Muso & LNV: Exact match and Possible match tabs are back; dropdown fixed

## 0.35.0 – 2026-10-31 (minor)
- Muso & LNV: click any version to see all its details; cleaner page with one row of tabs, one filter and a simpler versions list

## 0.34.0 – 2026-10-31 (minor)
- LNV vs IPRS step is back to the original screen from the live version: How the catalogue came out, To decide, Client/General amend, Not registered, New from IPRS, side-by-side review with Same/Different; its count now matches To decide

## 0.33.0 – 2026-10-30 (minor)
- New tabs in step 2: Exact match, Possible match and Not in the LNV, including the songs the app linked by itself

## 0.32.3 – 2026-10-30 (patch)
- LNV rows with different writers or publisher no longer sit next to the Muso song: they are folded away as not the same song, and the only answers shown are add or skip

## 0.32.2 – 2026-10-30 (patch)
- Fixed the song list on the left not scrolling

## 0.32.1 – 2026-10-30 (patch)
- Clearer same-song screen: only names really missing on the other side are marked, the top line no longer reads as if Muso and the LNV match, Same company under another name is said plainly, versions show every writer and publisher difference

## 0.32.0 – 2026-10-30 (minor)
- Review uses the full width with no empty margin on the left, shorter top of the page, and Undo for the last answer after moving on

## 0.31.0 – 2026-10-30 (minor)
- Simpler review screen: Muso and LNV side by side with only the differing names marked, answer buttons always on screen, one click answers and moves on, fewer filters and repeated text

## 0.30.0 – 2026-10-30 (minor)
- Review without boxes: Muso and the LNV side by side in one table; folding sidebar, Expand for the song, Less/More on Biggest wins, each part and the step text

## 0.29.0 – 2026-10-30 (minor)
- New professional look: sidebar with the client's four steps, clean white pages with fine lines instead of boxes, a progress track for the steps

## 0.28.0 – 2026-10-30 (minor)
- One flow per client: 1 Files, 2 Muso & LNV, 3 LNV vs IPRS, 4 Final LNV; clients open at their step; client list shows where each client is; old tools moved to More tools

## 0.27.0 – 2026-10-30 (minor)
- Fewer songs to check (Needs you / App answered), IPRS step rebuilt like step 1, one final LNV with Muso and IPRS together, final LNV in seconds and faster first open

## 0.26.1 – 2026-10-30 (patch)
- Removed the progress card from step 1

## 0.26.0 – 2026-10-30 (minor)
- Biggest wins (one answer settles many songs: a name, a non-writer, a publisher) and a progress bar showing where every Muso song stands

## 0.25.0 – 2026-10-30 (minor)
- Same-song rule: Muso maps to an LNV row only with the same writers and a shared publisher; Same person? cases answered once for every client

## 0.24.0 – 2026-10-29 (minor)
- Step 1 shows the LNV as the master and Muso as what adds or updates it: LNV row cards, what changes in the LNV, Muso versions, one choice; new Download updated LNV

## 0.23.0 – 2026-10-29 (minor)
- Muso and LNV checked together: one case per song (its Muso versions + its LNV rows in one block), one Confirm, two steps instead of three

## 0.22.0 – 2026-10-29 (minor)
- Step 1 Clean Muso now works like MRM-Extractor's Song Merge: same ISRC + same writers merged, suggestions and ISRC conflicts to review (A/R keys), merged list, manual type, Excel download

## 0.21.0 – 2026-10-29 (minor)
- Consolidate in three steps, one after the other: 1 clean Muso (duplicate rows merged into songs), 2 Muso vs LNV, 3 LNV vs IPRS – every case shown as full records one below another with differences marked; no yes/no questions

## 0.20.1 – 2026-10-29 (patch)
- Uploads failed after a rebuild (backend/media was deleted by the tests and recreated by Docker as root): tests now use a temporary folder; the Add-client wizard waits for the LNV before the Muso and IPRS files

## 0.20.0 – 2026-10-29 (minor)
- Song check: LNV, Muso export and IPRS report checked together in one screen – one verdict per song, only the open questions asked one at a time; Add client is now two steps (details, the three files); spreadsheets read up to 20× faster

## 0.19.0 – 2026-10-29 (minor)
- Data clean rebuilt like the Extractor's Song Merge: one queue per kind of decision, list on the left and one case on the right compared field by field with Same / Different marks and evidence points, one-key decisions saved in the background; duplicates no longer lump versions, remakes or other recordings together (Laxmikant: 158 → 25 to decide); IPRS mapping compare look restored

## 0.18.1 – 2026-10-28 (patch)
- Data clean is now a side-by-side compare: LNV on the left, the export on the right, one line per song with a coloured status and an Outcome menu the app pre-fills; filters for To decide, Duplicates, Missing, ISRC problems; no more questions

## 0.18.0 – 2026-10-28 (minor)
- Data clean answers what it is sure of by itself (same ISRC + title, same title + writer, certain duplicates, clean missing songs, empty cells) and asks only the rest – Laxmikant: 1,918 questions down to 437; every app answer shows why and can be changed

## 0.17.2 – 2026-10-28 (patch)
- Data clean shows every problem of a check at once in one clear list – plain question and answer buttons on each row, To answer / Answered / All, search, tick-boxes to answer many together; one-question-at-a-time mode removed

## 0.17.1 – 2026-10-28 (patch)
- Data clean made simple: the two sheets clearly labelled (LNV vs export), a plain-language summary, a numbered list of checks, and one question at a time with Yes / No / Skip buttons (keys Y N S) – table view still there for doing many at once

## 0.17.0 – 2026-10-28 (minor)
- New Data clean step: today's LNV vs one Muso / Apple Music / Spotify sheet – matching and duplicate finding in one pass, review tabs for ISRC & duplicates, artist names, missing details and links to check, plus a discrepancy & duplicate report

## 0.16.4 – 2026-10-24 (patch)
- Opening a big report is much faster: catalogue save looks works up by index and only rewrites what changed; processed reports survive app updates

## 0.16.3 – 2026-10-24 (patch)
- Much faster matching for big catalogues (Laxmikant: ~7.5 min → ~23 s): master index for codes and titles, cached name clean-up; results unchanged

## 0.16.2 – 2026-10-24 (patch)
- Removed unused files and old code; all spreadsheet types (xlsx, csv, ods …) kept out of git

## 0.16.1 – 2026-10-24 (patch)
- Updated master never changes a filled cell: any IPRS block with data stays untouched, new data and statuses go into the next empty block

## 0.16.0 – 2026-10-23 (minor)
- Earlier amendments in the master are kept: nothing new = block untouched; new problems or a changed status go into the next free IPRS block with only the new reasons

## 0.15.2 – 2026-10-23 (patch)
- Fix false amendments: a name initial no longer matches two words (S Rafeeq Ahmed ≠ Sushin Shyamprakash); a full word must agree

## 0.15.1 – 2026-10-23 (patch)
- Role code now beats the column in our master (no false 'role differs' amend; flagged as Fix our master); Excel view shows What to look at, Client tags and the master column of each writer

## 0.15.0 – 2026-10-23 (minor)
- Amend tabs explain each reason (impact, what to ask IPRS, proof, priority) and show the Purpose of amendment; Use IPRS / Keep ours on every differing row, choice replaces the other value; Excel view restyled

## 0.14.0 – 2026-10-23 (minor)
- IPRS steps 2 and 3 merged into one 'Match & review' step: outcome bar, To decide, new Client amend and General amend tabs grouped by reason, Not registered, New from IPRS

## 0.13.0 – 2026-10-23 (minor)
- Suggestion review: tick every master row that is the same song (versions sharing the IPRS code); all ticked rows get the IPRS work

## 0.12.0 – 2026-10-23 (minor)
- New suggestion review: IPRS vs master side by side, one-key decisions saved in batches, multi-select, Accept strong; LNV Alternate Work used for matching and IPRS title can be saved into it

## 0.11.0 – 2026-10-23 (minor)
- IPRS upload about 5x faster; Add client step 3 is Societies again – one upload lane per society (IPRS, PRS) with its own check and mapping button

## 0.10.0 – 2026-10-23 (minor)
- Add client now goes client → master → IPRS report → straight to mapping, resumes after a reload; simpler IPRS file-check step and step bar

## 0.9.7 – 2026-10-23 (patch)
- Fix: Continue on the Add client master step did nothing

## 0.9.6 – 2026-10-23 (patch)
- Add client page redesigned: step rail, live preview, icon fields, due-date quick picks and duplicate-client warning

## 0.9.5 – 2026-10-23 (patch)
- Sign-in page redesigned: split layout with brand panel, icon fields and Caps Lock warning

## 0.9.4 – 2026-10-23 (patch)
- Client tracker redesigned: total cards removed, richer client table with progress ring, society cards, owner chips and due-date pills

## 0.9.3 – 2026-10-22 (patch)
- Client pages load about 10x faster and show a loading screen until the data arrives

## 0.9.2 – 2026-10-22 (patch)
- Each slow page request now logs where its time went (database, Google Drive, processing); tracker counts load faster

## 0.9.1 – 2026-10-22 (patch)
- Pages load faster: processed reports stay cached, task lists skip report data, and an expired Google Drive sign-in no longer breaks the client list

## 0.9.0 – 2026-10-15 (minor)
- User roles: Rahul stays super admin; new Admin role (Durga) can add and manage members

## 0.8.3 – 2026-10-15 (patch)
- Super admin is now durgasingh.jr@gmail.com

## 0.8.2 – 2026-10-14 (patch)
- Deleting a client removes all its data in Neon and its files in Google Drive, all or nothing.

## 0.8.1 – 2026-10-14 (patch)
- Google Drive uploads run in the background (faster uploads); deleting a client now also removes its master file.

## 0.8.0 – 2026-10-14 (minor)
- Uploaded spreadsheets can be stored in Google Drive (manage.py drive_setup); local folder becomes a cache.

## 0.7.1 – 2026-10-14 (patch)
- Production settings tidy-up for deployment (HSTS over HTTPS, unused email setup removed).

## 0.7.0 – 2026-10-14 (minor)
- Neon Postgres (Singapore) is now the only database, starting fresh; IPRS/PRS uploads and pages much faster (bulk writes, shared cache).

## 0.6.1 – 2026-10-14 (patch)
- Removed the 'password too similar to name' rule when adding users.

## 0.6.0 – 2026-10-14 (minor)
- Database moved from SQLite to Neon Postgres (MRM_DATABASE_URL in .env); all existing data copied over.

## 0.5.0 – 2026-10-14 (minor)
- Login page: everyone must sign in; only the super admin (rahuljadhav0417@gmail.com) can add users. Excel files kept out of git.

## 0.4.1 – 2026-10-14 (patch)
- Renamed the app to MRM-Consolidator

## 0.4.0 – 2026-10-14 (minor)
- App can now be deployed with Docker (docker compose up), with production-safe settings and data kept in a volume

## 0.3.1 – 2026-10-08 (patch)
- Map with master: the song comparison is now one simple Excel-style table – green same, red different, yellow missing in our master, plain words, Use IPRS / Keep ours on the same row, 'Show only differences'

## 0.3.0 – 2026-10-08 (minor)
- Map with master: open any song to see every column of both files – side by side with Same / Different / Only in IPRS / Only in master, each writer next to their master slot, the IPRS rows as in the file, and all 1,398 master columns

## 0.2.0 – 2026-10-07 (minor)
- Reports step: Verification (re-reads the generated master, Amend and Registration files and checks every step – counts, no duplicates, right rows, IPRS values, statuses, and that every changed cell is explained) and a spreadsheet preview of the final master with before/after and where each value came from; faster LNV report export

## 0.1.1 – 2026-10-07 (patch)
- Map with master on a master with empty society columns: missing ISWC/ISRC count as 'Filled in step 3' (not Fix our master), waiting works get a 'Needs your decision' tile and are no longer counted as Only in master; footer version updates live in the dev server

## 0.1.0 – 2026-10-07 (minor)
- New IPRS step 3 'Fill IPRS columns': fills ISRC/ISWC/IPRS TUNECODE/Client status/General Status/Purpose of amendment per block from the IPRS report (one row per song, extra registrations in blocks 2-5), Not registered / Not our work, Confirm all suggestions, empty-master title+writers matching

## 0.0.1 – 2026-10-07 (patch)
- Map with master: chosen IPRS values now show in the master column (Added / Replaced in master, with the old value struck through); renamed titles show in the song list

## 0.0.0 – 2026-10-07 (baseline)
- Versioning starts. Society workspaces (IPRS, PRS) with Upload → Map with master → Reports.
- Map with master: choose per field which value our master keeps (Keep IPRS / Keep master, or Add to master when our master is empty); "Add all missing to master".
- Updated master (LNV format) download in Map with master and in Reports, with every chosen value applied.
- Footer shows the app version.
