/** What changed in each version, in short plain points – for the "What's new" popup. A version not written here shows
 *  its CHANGELOG entry, cut at its semicolons. No React here: unit-tested in Node. */

export const POINTS: Record<string, string[]> = {
  '3.12.0': [
    'A song saved to the LNV moves below the ones still to do – song wise and album wise.',
    'Inside an album too: save Song 1 and the page goes Song 2, Song 3, Song 1.',
    'Both lists count songs checked, versions checked, added songs and not our client.',
    'All of it in Muso vs LNV and in LNV vs IPRS.',
  ],
  '3.11.1': [
    'Edit any value: “Keep blank” leaves the cell empty. Only title and ISRC always need a value.',
    'Work type Instrumental: composer, lyricist and language can stay empty.',
  ],
  '3.11.0': [
    'LNV vs IPRS: list by album too – all songs of a film / album on one page.',
    'Bulk edit and Copy details across an album in LNV vs IPRS, with a live preview.',
    'LNV vs IPRS shows Type of Work and Work type, each with a pencil.',
  ],
  '3.10.1': [
    'Bulk edit and Copy details: field names in the preview stay whole.',
  ],
  '3.10.0': [
    'Map to another song and Also a version of are on every Other version card now.',
    'That includes recordings not in the LNV and songs you added yourself.',
  ],
  '3.9.4': [
    'Album wise: each song’s colour is only on its heading and outer border, the inside is plain again.',
  ],
  '3.9.3': [
    'Bulk edit and Copy details of an album open again where you left them, if you close without saving.',
    'Clear all starts again from the beginning.',
  ],
  '3.9.2': [
    'Bulk edit first asks which song to copy the details from, and shows them as the new values.',
    'Change any value there, tick the songs to change, see the preview, save.',
    'No song to copy from? Choose “No song – type the values”.',
  ],
  '3.9.1': [
    'Album wise: each song has a pastel colour of its own – yellow, pink, purple, blue, orange, teal.',
    'Its To check, Original and Other version share that colour, in light and dark mode.',
  ],
  '3.9.0': [
    'Muso vs LNV: list the songs “Song wise” or “Album wise” – remembered for each client.',
    'Album wise: all songs of a film / album on one page, each checked as before.',
    'Each album shows its songs, versions, new songs added and how far it is checked.',
    'Bulk edit: one Language, Composer, Lyricist, Publisher, Work type or Type of Work for the album.',
    'Copy details: from one song into other songs and versions of the same album.',
    'Live preview of every change – leave any one out before you save.',
    'Also a version of (Album wise): pick the album first, then the song.',
  ],
  '3.8.0': [
    'Download stage 1 LNV: first lists the songs whose Other version has the Original’s ISRC.',
    'Check a song, or proceed with the same ISRC – a song you proceed with is not listed again.',
    'Preview in LNV: such a song says “Not ready to save” until you check and confirm it.',
    'The whole-LNV preview shows them too, their ISRCs marked red.',
    'Fixed: an ISRC the LNV had only under “ISRC 1” went blank in the download once chosen.',
  ],
  '3.7.0': [
    'A name you type (composer, singer …) stays exactly as typed, in Original and Other version.',
    'The IPI / CAE name (PA) fills by itself only for names of the uploaded files – or when you pick it.',
    'Correct a name on the Muso side: the app asks if the LNV row should get it too.',
    'Save to LNV: if an Other version has the Original’s ISRC, a Recheck popup lists it.',
    'Move it to Original as an alternate title, keep it with the same ISRC, or recheck it.',
  ],
  '3.6.0': [
    'More than one ISRC in a cell: press ⋯, pick the ISRC, then Edit, Search or Create new metadata.',
    'Create new metadata: a popup filled from the song and the web search – change any field.',
    'Send it to Original, Other version, Also a version of, Not our client or Delete.',
    'Check details later keeps it in To check, with all its details.',
    'That ISRC leaves its old cell, the others stay. Remove the new song and it is back.',
    'Same in Muso vs LNV and LNV vs IPRS. Preview in LNV shows the new rows.',
  ],
  '3.5.3': [
    'IPRS report, Verification: no more false errors – it reads the downloaded LNV’s own columns.',
    'Verification of a big LNV takes seconds, and no longer fills the server’s memory.',
  ],
  '3.5.2': [
    'Alternative work name and Alternate Film / album: take the Muso song’s own name, or the Original’s.',
    'Both are in the “Keep” dropdown, with the name each gives – or leave it blank, or type your own.',
  ],
  '3.5.1': [
    'Searched on the web: two sections, ISRC and Spotify, each with its count – the last searched opens.',
  ],
  '3.5.0': [
    'Web search asks Spotify itself now: a Spotify link shows its exact ISRC.',
    'An ISRC shows the first album it came out on at Spotify – the real film before a compilation.',
  ],
  '3.4.0': [
    'Search icon beside every ISRC and Spotify link: looks it up on the web – not LNV, Muso or IPRS.',
    'Title, artists, album, label, date, length of that very ISRC or link; writers from Apple Music.',
    '“≈” – found by the same title, artist and length, not by the ISRC: check it.',
    'The popup moves, sizes and stays over the song; the newest search is on top.',
    'Minimise it: the yellow search mark beside the song’s counts opens it again.',
    'Kept in your browser until the song is saved to the LNV. Same in LNV vs IPRS.',
  ],
  '3.3.3': [
    'Version number only – the same as 3.3.2.',
  ],
  '3.3.2': [
    'Not our client moves the song out of the LNV at once – no confirmation. Put back undoes it.',
  ],
  '3.3.1': [
    'Fixed: a name you type (singer, composer, lyricist, publisher) stays as typed.',
    'The IPI / CAE list suggests as you type: pick one (its IPI comes too) or keep your own.',
    'Names in uploaded LNV, Muso and IPRS files still get the IPI / CAE list’s name.',
  ],
  '3.3.0': [
    'Match on moved from the song list to the song – beside Copy details (To check, Other version).',
    'It orders the matches: ISRC match puts the ones with the main version’s ISRC first.',
    'Copy details lists the rows in that same order. Same in LNV vs IPRS (Tunecode, ISWC, ISRC, Title).',
    '“Not this song” is gone: New row to LNV, Also a version of, Map to another song are buttons now.',
    'Where does it go? gets Not our client too – between Map to another song and Delete.',
    'Not our client: out of the client’s LNV – each on a “Not our client” sheet in the downloaded LNV.',
    'New tab at the top: Not our client – every song marked so, in both stages.',
  ],
  '3.2.0': [
    'Review songs · Match on: ISRC, Song name, Movie name, Composer, Lyricist, Singer, Label, Year.',
    'Each compares the song’s LNV rows with its main version – like the “match” chip on a row.',
    'Fixed: ISRC match held every song matched by an ISRC (160 of 160) – not only the main version’s.',
    'Fixed: Singer and Production match were nearly always on, for the same reason.',
    'Fixed: with a Match on picked, the name and ISRC questions still showed in the list.',
    'Fixed: the counts follow the list – Any match = Show all; a search or Which songs changes them.',
  ],
  '3.1.9': [
    'Fixes: 13 places where a wrong request crashed the server now answer with a clear message.',
  ],
  '3.1.8': [
    'IPRS uploads are written like the LNV: “Bolo Har Har Har”, “Mithun Naresh Sharma” – not in capitals.',
    'An IPRS title the Alternate column already has, spelt another way (Bola / Bolo), is not added again.',
    'Stage 2 · LNV vs IPRS is open to every member now, not only the admins.',
  ],
  '3.1.7': [
    'Version number only – the same as 3.1.6.',
  ],
  '3.1.6': [
    'LNV duplicates: “Keep both rows” (key B) – one song, both rows stay, none marked a repeat.',
    'LNV duplicates: a pencil on every LNV value – correct it there; “Put back” undoes it.',
  ],
  '3.1.5': [
    'Other questions no longer asks “Same ISRC on two LNV rows”.',
    'The ISRC is settled when the song itself is checked.',
  ],
  '3.1.4': [
    'Users is now in the sidebar for the admins (it was in the profile menu).',
    'swatantra.goongoonalo@gmail.com is the super admin.',
    'The former super admin is now an admin.',
  ],
  '3.1.3': [
    'Each section’s explanation (To check, Original …) is behind the “i” next to its name now.',
    'Stage 2 · LNV vs IPRS is being built: open to the admins only for now, marked “Admins”.',
  ],
  '3.1.2': [
    'Copy details: each cell that changes shows its new value with a tick – untick it to keep that value.',
    'So one copy can send the Title to some versions and the Composer to others.',
    'The “i” in Copy details explains every step, with an example.',
  ],
  '3.1.1': [
    'Copy details now sits on the To check heading – and works on the matches still to check.',
    'It opens with the Original as the row to copy from and every match ticked to paste into.',
    'Also on the Original column (“Copy to the matches”) and on Other version – in both stages.',
  ],
  '3.1.0': [
    'Type all details: Language, Type of Work and Work type are dropdowns – the same lists as the table.',
    'Credits replace the separate boxes: + adds a person, the role from a dropdown (Singer, Author …).',
    'Names are suggested from the IPI / CAE list; CAE / IPI and the LNV’s Joshua ID fill in by itself.',
    'Shares follow 25 · 25 · 50 split among the names until typed; Mechanical = Performance until typed.',
    'Copy details: pick a row, tick fields and versions of the same song – see a preview, then Paste.',
    'Today: songs completed, their versions and songs added – on the step and on the clients list.',
    'LNV vs IPRS gets Add a song and Copy details too; text on the clients list no longer spills over.',
  ],
  '3.0.4': [
    'LNV vs IPRS: no separate ISRC check row – an ISRC that differs says why in the ISRC row itself.',
    'Client status shows the client’s share as “client IPRS x% · LNV y%” instead of “x% of y%”.',
  ],
  '3.0.3': [
    'LNV vs IPRS: Shares C · A · E get a pencil – each name with its %, kept only at 100%.',
    'Typed shares show at once in the Composer, Lyricist, Publisher cells and go into the stage 2 LNV.',
    'LNV vs IPRS: Client status, General status and Purpose of amendment can be typed; Put back.',
  ],
  '3.0.2': [
    'LNV vs IPRS: the ⋯ menu downloads the stage 2 LNV (step 3’s answers in it), not the final LNV.',
  ],
  '3.0.1': [
    'LNV vs IPRS gets Muso vs LNV’s tools: Review songs · Saved to the LNV · Undo · All saved · ⋯.',
    'The steps sit at the top right: Answer · Confirm the app’s answers · Mark as completed.',
    'Song list closes by itself or locks open (W), as wide as you drag it; Order, Which songs, Match on.',
    'Tables: hold the mouse (left or right button) and drag across – or use the scroll bar on top.',
    'Every value has its pencil – the LNV row’s and the IPRS work’s – with Put back.',
    'Preview in LNV: the song’s rows in the final LNV, typed over in place, then Save to LNV · completed.',
  ],
  '3.0.0': [
    'LNV vs IPRS is song by song now, like Muso vs LNV: the LNV’s Original, its versions, the IPRS works.',
    'Each IPRS work: Original, Other version (its row or a new one), New row, Map to a song, Not ours.',
    'Checks: tunecode on the row, ISRCs, shares 25 · 25 · 50, Client status and General status.',
    'Asked, never written over: alternate title / album, ISRCs only IPRS has, CAEs (LNV, IPI list).',
    'Not in the LNV: works the LNV lacks. Only in the LNV: songs to register at IPRS.',
    'The final LNV follows these answers; “Earlier match & review view” keeps the old screen.',
  ],
  '2.7.0': [
    'Assign a client: it is prepared right away, so it opens at once for the people assigned to it.',
    'Open a client again: no new calculation as long as nothing in it changed.',
    'Saving an answer loads only what changed – less waiting, also when several people work.',
    'The database server does not answer? The app says so, keeps trying and opens by itself.',
    'You stay signed in, and your screen stays as it is, while the server is away.',
  ],
  '2.6.0': [
    'Assign: opens the list of users – an admin ticks who works on the client, up to 3 people.',
    'Only the people assigned to a client and the admins see it.',
    'One song, one person: a song somebody has open shows “<name> is working” – check it after.',
    'It opens by itself when they finish; until then “Next free song” takes you on.',
    'Two people on one client never write over each other: the app says what was not saved, and why.',
  ],
  '2.5.18': [
    'Added by <name> column: every field has its pencil now – like the LNV and Muso columns.',
    'The same pencils on its card in Added by you – a change shows in both places.',
    'Language, Type of Work and Work type: picked from the list, like any other version.',
  ],
  '2.5.17': [
    'Add a song → Type all details: asks where it goes – Original, or Other version and its kind.',
    'A typed song shows in Original / Other version as “Added by <name>”, and in Added by you.',
    'One song, both places: move it, change its kind, edit or link it from either one.',
    'Composers and lyricists: the CAE / IPI number is optional now.',
    'Popups: closing or saving a popup opened from another goes back to that one, not the page.',
    'Leaving with unsaved changes asks: Save, Discard or Stay – a closed window keeps them 24 h.',
  ],
  '2.5.16': [
    'Add a song: tick several songs at once – then one click for all of them.',
    '“Add to <song>” (Original named): they go to its To check – Original, Other version or New row.',
    '“Create new row”: each song Not in the LNV (or deleted) gets a row of its own (New row).',
    'The popup stays open after adding – tick more songs, or close it.',
  ],
  '2.5.15': [
    'Also a version of…: songs Not in the LNV and New row songs can be ticked too (filter by where).',
    'A song Not in the LNV (or New row) has its own “Also a version of…” – link it to other songs.',
    'It shows in those songs as an Other version; its Orginal Title names them, “ | ” between.',
  ],
  '2.5.14': [
    'Alternative work name and Alternate Film / album: editable for every song and version now.',
    'Main version column, unchecked versions, new rows, Not a match rows and typed songs included.',
    'Add a song: finds this song’s own versions and songs sent to a new row – by title or ISRC.',
    'Typing an ISRC a sheet has: the song is named, with “Choose it” to pick it from the sheet.',
    'Also a version of…: link a match to several other songs – it shows there as Other version.',
    'A linked row’s Orginal Title names each song, “ | ” between them (preview and downloads).',
  ],
  '2.5.13': [
    'Last match sent to a new row or mapped away: the song stays in Songs – All checked, to save.',
    'Mapped to another song: checked there as Other version, marked “Mapped from …”.',
    '“A row of its own” for a version: checked in Other version – it no longer comes back to check.',
    'The song’s preview shows its new rows and what was mapped away; Save works for these songs.',
    'Stage 1 preview and downloads now include rows sent to a new row and mapped versions.',
  ],
  '2.5.12': [
    'Which songs: “Not started” and “Partly checked” – no dash in front any more.',
  ],
  '2.5.11': [
    'Order → Left to check 1 / 2: only the songs with 1 or 2 matches left. Least / Most left to check.',
    'Completed and Completed today show songs and versions: “5 songs · 20 versions”.',
    'Clients list: each client shows its completed songs and the versions checked in them.',
    'A filter picked while a checked song waits for its save preview now applies at once.',
    'Review songs: Duration row after Language (mm:ss) – Muso’s, editable; the LNV row’s too.',
    'Downloads: new rows from Muso get their Publisher (Muso’s, else the Original’s).',
    'Sidebar: Stage 1 and Stage 2 fold open and shut – shut at first, with the count left.',
  ],
  '2.5.10': [
    'Review songs: no more “error 500” when a song went to a new row and a recording was mapped.',
  ],
  '2.5.9': [
    'Review songs: rows with no LNV row (Other version, the song’s row) – Alternative work name editable.',
    'New row under Film / album: Alternate Film / album – fills itself with the film / album not kept.',
    'Change it, type your own or leave it blank – also in the song’s preview in the LNV.',
    'Every LNV download has a new column, Alternate Movie Name, right after Movie Name.',
  ],
  '2.5.8': [
    'A page left open during an update shows “vX is live – Reload”: one click to the latest version.',
    'After an update the next visit always loads the latest version (no old copy kept).',
  ],
  '2.5.7': [
    'On the main site: the Language, Type of Work and Work type rows of 2.5.6 (see below).',
  ],
  '2.5.6': [
    'Review songs: new rows after Link – Language, Type of Work, Work type – dropdowns with a search box.',
    'Language: India’s languages (Hindi, Bengali, Bhojpuri …) – “oriya” finds Odia, “bangla” Bengali.',
    'Type of Work: Film Song, Album Song, Film BGM, TV BGM, TV Title, TV Songs, WEB Series …, AD Jingle.',
    'Work type: Vocals or Instrumental. Not in a list? Type it → Add – it is there for every user.',
    'Put a match in Original: pick its three in What the Original keeps.',
    'Other versions start with their LNV row’s, compared with the Original (yellow when different).',
    'The song preview, the download preview and every stage 1 LNV have the three columns.',
  ],
  '2.5.5': [
    'Database not answering: pages show an error after 10 seconds instead of loading for minutes.',
  ],
  '2.5.4': [
    'Which songs → “– completed today”: only the songs saved to the LNV today, with their count.',
    'Today is this computer’s date. A song completed again keeps its newest time.',
  ],
  '2.5.3': [
    'Every download writes names “Raju Singh” – never RAJU SINGH, RAJU Singh or raju singh.',
    'Singer, Composer, Lyricist, Publisher and Label – the LNV’s own names too.',
    'In the LNV files, the Excel lists and the merged Excel. Initials stay: KK, AR Rahman, Zee TV, UTV.',
    'Song titles and films stay as the LNV has them. MRM changes says how many names were written so.',
  ],
  '2.5.2': [
    'Every popup opens over a blurred page: “… in the LNV”, What the Original keeps, What’s new …',
    'Their explanations sit behind an ⓘ beside the title – hover it to read them.',
  ],
  '2.5.1': [
    'Download preview: the colour key shows how many cells have each colour.',
    'Hover a colour (or Tab to it): its cells column by column – ISRC, Singer, Label … – most first.',
    'The box is in that colour. With a search, the counts are of the rows found.',
    'The preview opens over a blurred page and takes 80% of the screen.',
    'Extra explanations (“When the checks are done …”) sit behind an ⓘ – hover it to read them.',
  ],
  '2.5.0': [
    'What the Original keeps: a value edited on the LNV row in To check is its LNV value, marked Edited.',
    'It is picked already – the preview and the LNV file keep it. Pick Muso’s and it stays on offer.',
    'The LNV file’s own value (before the edit) and Leave it blank are offered under it.',
    'All from the LNV keeps your edits. Link: All links is offered when the song has more than one.',
  ],
  '2.4.0': [
    'Edits in To check stay on their own LNV row – a title typed for one row no longer changes others.',
    '“Keep the LNV’s title” keeps each row’s own title, never the first row’s on all of them.',
    'The Original keeps every link of the song: its rows’ and Muso’s – Spotify ID, YouTube, Website1/2.',
    'Download preview: every cell in the file’s colours, and what each colour means.',
    'The same colour key is at the top of the MRM changes sheet in the file.',
  ],
  '2.3.2': [
    'Any field can be left blank – not the LNV’s value, not Muso’s, nothing typed.',
    'Keep list → Leave it blank, in every field (What the Original keeps too).',
    'Or empty the box when you type a value and press ✓: the field is left blank.',
    'The downloaded LNV has that cell empty – a person’s CAE, role and shares go with the name.',
  ],
  '2.3.1': [
    'Suggestions find a member by any word as you type: “Joshua” finds Joshua Rajinder Singh Panesar.',
    '“Joshua Rajendra” or “Joshua Raj” put Joshua Rajinder Singh Panesar first.',
    'A name written the way you type it comes before one that only sounds like it.',
  ],
  '2.3.0': [
    'Customise a singer, composer, lyricist or publisher: the IPI / CAE list suggests as you type.',
    '“Did you mean”: the member with that name (PA or PP), their real name, IPI and every PP name.',
    'Then names like it, for a name spelt another way. A click puts the member’s PA name in.',
    'Enter keeps the name as typed; ↑ ↓ pick a suggestion; Esc closes the list.',
    'Every match checked but not saved? Before the next song opens, its preview shows again.',
    'Save to LNV moves it to Completed and opens the next song – or go on without saving.',
    'Stage 1 LNV: the ISRC column has the ISRC the LNV kept only in its IPRS columns (ISRC 1 …).',
    'Download Completed songs only – or Checked songs, or Every row.',
    'Filter All checked or Completed → Preview every row of the file, songs or albums A–Z, then download.',
  ],
  '2.2.2': [
    'The downloaded LNV has the LNV Final Format’s columns, in its order.',
    'New after Movie Name: Orginal Title (the song’s Original), Track version (Original, Lofi, Remix …).',
    'Checked as, Row in the uploaded LNV, Main version and Remark moved to a new MRM details sheet.',
    'Every value, link, colour, width and formula stays in its column – a person’s CAE stays beside them.',
    'A column the format lacks stays at the end only when it holds values; the change list says so.',
  ],
  '2.2.1': [
    'To check: each LNV row shows the LNV’s own values – its pencil changes the LNV row, not Muso.',
    'Every match says how many fields match ("3/8 match"). Point at it or click: which ones.',
    'The main version has Original · Other version · Delete too – also with no LNV row.',
    'Other version first asks what kind of version it is. A kind added there is for everyone, once.',
    'Other version: no main version column; an LNV row and its Muso recording are one column.',
    'Original shows its one row once; the ones put there after it are marked "Alternative title".',
    'Preview in LNV ends with a Version column. ✕ closes "What the Original keeps".',
    'A narrow song list puts its filters under each other – none is cut off.',
  ],
  '2.2.0': [
    "First match put in Original: pick what it keeps – Muso's value or the LNV's – field by field.",
    'The matches left are then compared with that Original. "What it keeps" changes it any time.',
    'Other version: a Version dropdown – Lofi, Remix, Remake, Male, Female … picked from the title.',
    'Change it when it is another kind. It goes into "Checked as" in the LNV: Other version · Lofi.',
    "More room to compare: the song's head on two lines, Undo and Delete in its ⋯, wider tables.",
    'Help (i) shows what each section means; the main version is folded to one line.',
    'The steps (Answer · Confirm · Mark as completed) sit at the top right, opposite the client.',
    '⋯ menu → Layout: lock the song list or the sidebar open and set their width (or drag the edge).',
  ],
  '2.1.2': [
    'Review songs: the stage bar (Mark as completed, Download stage 1 LNV) is in the ⋯ menu too.',
    'The tabs are now right under the client name – more room for the songs.',
    'Step 3 "Mark as completed" opens it. A dot on ⋯: answers changed – complete again.',
  ],
  '2.1.1': [
    'Review songs: the summary under the tabs is now the ⋯ button at the end of the tabs (or H).',
    'It opens over the songs: lists, Download Excel, progress and the last updated song.',
    'Esc, H or a click elsewhere closes it – the songs keep the room.',
  ],
  '2.1.0': [
    'Review songs: the ⇈ button at the end of the tabs (or the H key) hides the summary below them.',
    'Hidden: lists, Download Excel, progress and last updated song – the songs get the room.',
    'Press it again (or H) to show the summary. Your choice is kept in this browser.',
  ],
  '2.0.2': [
    'Laptop screens (like 1366×768): smaller text, buttons and sidebar – more of each page fits.',
    'Short screens: the review no longer scrolls past the bottom. Big screens look the same.',
  ],
  '2.0.1': [
    'Docker: opening a client no longer fails with an error when the uploads folder was new.',
  ],
  '2.0.0': [
    'Every match starts in To check, compared with the main version found from Muso.',
    'Under every match: Original · Other version · Delete. The suggested one is ringed.',
    'Original starts empty. The first match put there is the song’s one row in the LNV.',
    'Matches put in Original after it: their titles go into its Alternative work name, with | between.',
    'Other version: a row of its own each, right under the Original – a new row for a Muso-only version.',
    'Delete: the LNV row leaves the downloaded LNV, a Muso version gets no row. Put back any time.',
    'Each match checked adds to Checked. All checked: Preview in LNV opens by itself.',
    'Preview in LNV: the song’s rows as the LNV gets them – change any value right there.',
    'Save to LNV marks the song Completed. Preview in LNV opens again whenever needed.',
    'New filter and progress: Completed. Old Possible matches count as Other version.',
    'Matches only ticked before 2.0 (no section): back in To check – choose a section again.',
  ],
  '1.8.2': [
    'Download stage 1 LNV: only the songs you checked – or choose Every row for the whole LNV.',
    'Serial numbers (SN) run 1, 2, 3 … in the file’s order. The old row number stays beside it.',
    'Mark as completed still sends every row on to LNV vs IPRS.',
  ],
  '1.8.1': [
    'Every Excel list can be downloaded, also when it is empty.',
    'Stage 1 LNV: every song you checked is in it – a version checked beside no LNV row too.',
    'New column Checked as: Exact match, Possible match, Other version, New row or Typed by you.',
    'Checked versions are in the Excel lists: Checked matches, Left to check and their section.',
  ],
  '1.8.0': [
    'The ISRC decides: an LNV row with the main version’s ISRC is an exact match, whatever its title.',
    'The singer is shown beside it (same or other singer) – it never moves a match.',
    'Every exact match is one row in the LNV: choose its title and each value from Muso or any LNV row.',
    'The other titles go into the Alternative work name, with | between them.',
    'Under every match: Exact match · Possible match · Other version. Move it – it is then checked.',
    'New section Other version: remixes, lofis and other versions, against the main version.',
    'Possible match: each Muso recording next to its LNV row, in one table (X or Y scroll).',
    'Change a Muso recording that matches an LNV row: the app offers the same change on the row.',
    'Download: possible matches right under the exact one, then other versions, the main title beside.',
    'Names go into the LNV as the IPI / CAE list’s real names (PA), not stage names.',
    'Match on filter: songs with an ISRC match, a singer match or a production match, with counts.',
  ],
  '1.7.0': [
    'Alternative work name fills itself: keep the LNV’s name and Muso’s goes there, or the reverse.',
    'ISRC: all ISRCs of a song in one cell, with | between them. No ISRC twice.',
    'Release date: the full date from Muso, next to the LNV’s release year.',
    'Muso data can be edited too. The file’s value stays below it: Put back brings it back.',
    'Link: replace an old link with a working one, on the LNV or the Muso side.',
    'Matches stay on screen until all of them are answered. “Not a match” is marked, with Put back.',
    'A song leaves “Left to check” only after its last match.',
    'Last updated song: its name, date, time and who. Press Continue from here.',
    'Left to check, Partly checked, All checked: on every song, as filters and in Excel.',
    'Downloads are much smaller: 5.3 MB is now 0.9 MB. No data is lost.',
    'Safer: uploads, links and answers are checked before they are saved.',
  ],
  '1.6.1': [
    'Not in the LNV: map a song to an existing ISRC or song, from the Muso or the LNV list.',
    'Remark: choose why the song is mapped.',
    'Settings: add and edit the remarks. Everyone sees the same list.',
    'The LNV has a Remark column at the end, with the same words.',
    'A song mapped to another gets its own LNV row, unless you say it is the same song.',
    'Sidebar fixed: the icon you point at is the one that opens.',
  ],
  '1.6.0': [
    'Rest the pointer on anything for 5 seconds: a small box says what it means.',
    'Change the title right in the Title row. The extra title row is gone.',
    'Download Excel: exact matches, possible matches, left to check, not in the LNV and more.',
    'Add a song: pick it from the sheet, or type all its details.',
    'Undo: open a song, see its changes, and take back the ones you choose.',
    'Counts stay right: one tick moves one match from “to check” to “checked”.',
    '“Only this LNV row is not it”: turn down one wrong row, keep the rest.',
    'What’s new: this box opens once per version. Click the version to see it again.',
  ],
  '1.5.1': [
    'Possible matches in two tables: Muso versions, then LNV rows, against the main version.',
    'A Delete song button on every match.',
    'Counts are in the list dropdown.',
  ],
  '1.5.0': [
    'IPI / CAE list: upload it once, names show as the member’s real name.',
    'New row and Deleted songs lists. Songs in them map back.',
    'Possible matches scroll across or down.',
  ],
  '1.4.1': ['The pencil and the Keep button are always at the same place.'],
  '1.4.0': ['The sidebar and the song list close by themselves. Lock them to keep them open.', 'Two stages in the sidebar: Muso vs LNV, then LNV vs IPRS.', 'New logo.'],
  '1.3.2': ['Customise: the pencil opens the box to type right there.'],
  '1.3.1': ['Mark Muso vs LNV as completed.', 'New page: LNV vs IPRS.', 'Download the LNV sorted by song or by album.'],
  '1.3.0': ['Keep the LNV’s value, take Muso’s, or type your own.', 'Map a song that is not in the LNV to a match.', 'Links to Spotify and other sites.'],
}

export type Release = { version: string; date: string; points: string[] }

export function releases(changelog: string): Release[] {
  const out: Release[] = []
  for (const part of changelog.split(/^## /m).slice(1)) {
    const m = part.match(/^(\d+\.\d+\.\d+) – (\d{4}-\d{2}-\d{2})/)
    if (!m) continue
    const notes = part.split('\n').slice(1).filter((l) => l.startsWith('- ')).map((l) => l.slice(2).trim())
    out.push({ version: m[1], date: m[2], points: POINTS[m[1]] ?? notes.flatMap((t) => t.split(/;\s+/)).map((t) => t.trim()).filter(Boolean).map((t) => t[0].toUpperCase() + t.slice(1)) })
  }
  return out
}

const KEY = 'mrm-seen-version'
/** Does this browser's user still have to see this version's changes? */
export const unseen = (version: string) => { try { return localStorage.getItem(KEY) !== version } catch { return false } }
export const markSeen = (version: string) => { try { localStorage.setItem(KEY, version) } catch { /* private mode */ } }
