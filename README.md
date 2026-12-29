# The Ranchers: league website

A website for the Ranchers fantasy football league (ESPN league 792131649). Every Tuesday morning it pulls the latest results from ESPN and republishes itself. The site is free to host on GitHub Pages.

## What's in this folder

| Path | What it is |
|---|---|
| `site/` | The website: `index.html`, `app.js`, `styles.css` |
| `site/data/league.json` | League data from ESPN. **Rebuilt automatically every week. Don't edit it.** |
| `site/data/extras.json` | **Yours to edit:** mottos, bios, rivalries, rules, bets, awards, weekly notes |
| `scripts/` | The code that pulls data from ESPN |
| `.github/workflows/update.yml` | The weekly schedule (Tuesdays, about 4–5 AM Mountain) |
| `workflow-copy.yml` | A visible copy of the schedule file, in case `.github` doesn't upload (see step 3) |

## One-time setup (about 15 minutes)

### 1. Get your two ESPN cookies
The league is private, so the site needs your ESPN login cookies to read it.

1. In Chrome on your computer, go to **fantasy.espn.com** and make sure you're signed in.
2. Right-click anywhere on the page, then click **Inspect**.
3. In the panel that opens, click the **Application** tab. If you don't see it, click `>>` to find it.
4. On the left, open **Cookies** and click **https://fantasy.espn.com**.
5. Find **`espn_s2`** and copy its **Value**. It's a long string.
6. Find **`SWID`** and copy its **Value**. It looks like `{XXXXXXXX-XXXX-...}`.

Keep both handy, and don't share them with anyone. They work like a login.

### 2. Make a GitHub repository
1. Create a free account at **github.com** if you don't have one.
2. Click **+** (top right), then **New repository**.
3. Name it something like `ranchers-league`. Set it to **Public** (free GitHub Pages needs that), then click **Create repository**.

> Public means anyone can see the code and league scores. **Your ESPN cookies stay hidden**, because they're stored as secrets in step 4.

### 3. Upload the files
1. On the new repository page, click **uploading an existing file**.
2. Unzip the download, open the folder, select **everything inside it**, and drag it onto the page. Then click **Commit changes**.
3. Check that a **`.github`** folder appears in the file list. Macs hide folders whose names start with a dot, so it often gets left out. If it's missing:
   - Click **Add file**, then **Create new file**.
   - Type the name exactly: `.github/workflows/update.yml`
   - Open `workflow-copy.yml` from the download, copy all of it, and paste it in. Then click **Commit changes**.

### 4. Add the cookies as secrets
1. In the repository, click **Settings**, then **Secrets and variables**, then **Actions**.
2. Click **New repository secret**. Name: `ESPN_S2`, Secret: paste the espn_s2 value. Click **Add secret**.
3. Click **New repository secret** again. Name: `ESPN_SWID`, Secret: paste the SWID value. Click **Add secret**.

### 5. Turn on the website
1. In **Settings**, click **Pages** on the left.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.

### 6. Run it for the first time
1. Click the **Actions** tab. If it asks, click the button to enable workflows.
2. Click **Update league site** on the left, then **Run workflow**, then the green **Run workflow** button.
3. Wait about 2 minutes for a green check mark.
4. Your site is now live at **`https://YOUR-GITHUB-NAME.github.io/ranchers-league/`**. The link also appears under **Settings → Pages**.

From now on it updates itself every Tuesday. To refresh it sooner, for example right after a playoff game, repeat step 6.

## Customizing it
Open `site/data/extras.json` on GitHub, click the pencil icon, edit, and click **Commit changes**. The site rebuilds within a couple of minutes.

- **managers:** a motto, favorite NFL team, hype song, rival, and bio for each manager. `photo` can be a link to an image.
- **rivalries:** official rivalries with a trophy and stakes. Copy the format from `_rivalries_example`.
- **rules:** items under each heading. Empty headings are hidden.
- **bets:** league side bets. **awards:** yearly awards.
- **wire:** a commissioner's note that runs at the top of that week's Ranchers Report.
- **matchupOfTheWeek:** the site picks the Matchup of the Week automatically (the two best teams playing each other). To pick it yourself, list the two managers for that week, as in `_matchupOfTheWeek_example`.
- **managerAliases:** if someone's ESPN name changes, map the old name to the new one so their history stays together.
- **removedManagers:** anyone who left the league. They're hidden from every page; their old games still count for everyone else and show the opponent as "Former member".

## If something breaks
- **The update fails with "ESPN refused the request (401)":** the cookies expired, usually after about a year. Redo step 1, then update the two secrets in step 4.
- **New season:** nothing to do. The script switches to the new season in August and keeps every past season.
