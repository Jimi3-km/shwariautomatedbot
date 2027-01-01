# Connecting the Google script to the reel agent's chat

The Google script reads each reel and finds the official page. These changes
make it tell the chat what it found, so the agent can offer to apply. They are
for your own copy of the script.

1. In **Project Settings → Script Properties**, add `CHAT_URL` with the value
   `https://ai.tryavora.space/api/reels/found`.
2. In `Code.gs`, paste this function above `function handleReel_`:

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
   ```

3. In `handleReel_`, add this line just above the last `finish_(file, m);`:

   ```js
   tellChat_(m, { title: out.name || w.opportunity || '', url: out.url || '', why: out.why || '', open: !!out.added || /^already in your tracker/.test(out.why || '') });
   ```

4. In `giveUp_`, add this line at the end:

   ```js
   tellChat_(m, { why: 'I could not read it (' + clean_(why, 150) + ')', open: false });
   ```

5. Save. The timer uses the saved code, so no new deployment is needed.
