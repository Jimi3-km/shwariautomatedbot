# Connecting the Google script to the reel agent's chat

The Google script watches each reel, writes down what is said and shown, and
finds the official page. These changes make it split a reel that lists several
opportunities, and tell the chat what it found so the agent can apply. They are
for your own copy of the script.

The address of the chat is `CHAT_URL`. Put it in `DEFAULTS`, or in **Project
Settings → Script Properties**: `https://ai.tryavora.space/api/reels/found`.

The timer uses the saved code, so no new deployment is needed.

## 1. Above the comment on `handleReel_`

```js
/** Tells the Instagram chat what a reel was about. A failure never stops the reel being saved. */
function tellChat_(m, o) {
  const url = prop_('CHAT_URL');
  if (!m.dm || !url) return;
  try {
    UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      payload: JSON.stringify(Object.assign({ secret: prop_('WEBHOOK_SECRET'), key: m.key }, o)) });
  } catch (e) { problem_('The chat could not be told about a reel.'); }
}

/** A reel that lists several opportunities: each becomes its own small file, looked up on the next runs. */
function splitReel_(file, m, w, link) {
  w.list.forEach((o, i) => {
    const key = m.key + '-' + (i + 1);
    if (folder_().getFilesByName(key).hasNext() || reelSeen_(key)) return;
    const note = ['One opportunity from a reel that lists several: ' + o.name, o.organisation && 'Organiser: ' + o.organisation,
      o.deadline && 'Deadline in the reel: ' + o.deadline, o.details, o.links.join(' ')].filter(Boolean).join(' | ');
    saveMeta_(folder_().createFile(Utilities.newBlob(note, 'text/plain', key)), { dm: m.dm, key: key, note: note, link: link, child: 1 });
  });
  addReel_({ Date: dateCell_(today_()), 'Reel link': link, Creator: w.creator, Category: w.category, 'Topic tags': w.topics.join(', '),
    'Added to tracker': 'N', 'Why not': 'lists ' + w.list.length + ' opportunities: each gets its own row', Summary: w.summary, Key: m.key });
  tellChat_(m, { names: w.list.map(o => o.name) });
  finish_(file, m);
}
```

## 2. In `handleReel_`

Just above `const out = decide_(w, link);`:

```js
  if (w.list.length > 1 && !m.child) return splitReel_(file, m, w, link);
```

Just above the last `finish_(file, m);`:

```js
  tellChat_(m, { title: out.name || w.opportunity || '', url: out.url || '', why: out.why || '', open: !!out.added || /^already in your tracker/.test(out.why || ''),
    watched: !(isText && !m.child && /^https:\/\/(www\.)?instagram\.com\//.test(m.link || '')) });
```

## 3. At the end of `giveUp_`

```js
  tellChat_(m, { why: 'I could not read it (' + clean_(why, 150) + ')', open: false });
```

## 4. In `watchReel_`

Replace the line that starts `'If the reel shows several opportunities` with:

```js
    'Add two more keys to the object, with transcript as its first key:',
    'transcript (everything said, word for word, then all on-screen text, up to 6000 characters; write it before you decide anything else),',
    'opportunities (when the reel names two or more things a person could apply for: up to 5 objects, the main one included, each with',
    'name, organisation, deadline, links (array) and details (one sentence on what it is and who can apply); otherwise []).',
    'Use only names that are said, shown or in the caption. Never fill a list with your own guesses.',
    'A conference, event or trip that pays or funds the people who attend is a Programme, not a Tool or tip.',
```

## 5. In `checkWatch_`

Just above `return {`:

```js
  const list = (Array.isArray(o.opportunities) ? o.opportunities : []).filter(x => x && typeof x === 'object').map(x => ({
    name: clean_(x.name, 120), organisation: clean_(x.organisation, 120), deadline: clean_(x.deadline, 80),
    links: arr(x.links, 300), details: clean_(x.details, 400) })).filter(x => x.name).slice(0, 5);
```

and add `list: list,` as the first line inside that `return {`.
